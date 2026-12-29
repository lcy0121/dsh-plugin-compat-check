#!/usr/bin/env node
/** rc.1 Desktop Host IPC update handoff. Never starts the updater or main UI. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { createOwnedLiveHost } from "./owned-live-host.mjs";
import { stageOwnedCandidate, verifiedArchive } from "./owned-candidate.mjs";

const version = "0.4.0-rc.1";
const report = "/plugin-compat-check/report?refresh=1";
const deadline = 10000; // Desktop shell control and graceful-exit deadlines.

export function waitDesktopReply(child, label, requestId, ms = deadline) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error(label + " timed out")), ms);
    function finish() {
      clearTimeout(timer);
      child.off("error", fail);
      child.off("exit", exit);
      child.off("message", receive);
    }
    function fail(e) {
      finish();
      reject(e);
    }
    function exit(code, signal) {
      if (label === "shutdown" && acknowledged && code === 0 && !signal) {
        finish();
        resolve();
        return;
      }
      fail(new Error(label + " exited before completion: " + (code ?? signal)));
    }
    let acknowledged = false;
    function receive(row) {
      if (row?.type === "fatal")
        return fail(new Error("Desktop Host reported a fatal error"));
      if (label === "ready") {
        if (row?.type !== "ready") return;
      } else if (label === "shutdown") {
        if (row?.type !== "shutdown-complete") return;
      } else if (row?.type !== "update-tasks" || row.requestId !== requestId)
        return;
      if (label === "shutdown") {
        acknowledged = true;
        return;
      }
      finish();
      resolve(row);
    }
    child.on("message", receive);
    child.once("error", fail);
    child.once("exit", exit);
  });
}

async function generation(owned, driver, profile, run) {
  const runtime = path.resolve(driver.module, "../../../../..");
  const entry = path.join(
    runtime,
    "node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js",
  );
  const child = spawn(
    driver.command,
    [...driver.args, entry, runtime, profile, ""],
    {
      env: driver.env,
      cwd: profile,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      detached: true,
    },
  );
  const secret = randomBytes(32).toString("base64url");
  const cookie = "dsh-desktop-session=" + secret;
  let requestId = 0;
  try {
    function authenticate(msg) {
      if (msg?.type !== "starting") return;
      child.off("message", authenticate);
      child.send({ type: "desktop-auth", secret });
    }
    child.on("message", authenticate);
    const ready = await waitDesktopReply(child, "ready", undefined, 60000);
    assert.match(ready.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const get = (route, auth = cookie, signal = AbortSignal.timeout(60000)) =>
      fetch(new URL(route, ready.url), {
        headers: { cookie: auth, "x-dsh-compat-request": "1" },
        signal,
        redirect: "error",
      });
    const control = async (action) => {
      const id = ++requestId;
      const response = waitDesktopReply(child, action, id);
      child.send({ type: "update-tasks", requestId: id, action });
      const row = await response;
      assert.equal(row.error, undefined);
      assert.equal(row.work, null);
    };
    const status = async (route, auth) => {
      const r = await get(route, auth);
      await r.body?.cancel();
      return r.status;
    };
    const refresh = async () => {
      const response = await get(report);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.ok, true, body.error);
      assert.equal(body.report.dshVersion, version);
      assert(body.report.plugins["dsh-plugin-compat-check"]);
      return Date.parse(body.computedAt);
    };
    const result = await run({ control, status, refresh, get, cookie });
    const stopped = waitDesktopReply(child, "shutdown");
    child.send({ type: "shutdown" });
    await stopped;
    return result;
  } finally {
    await owned.stop({ child });
  }
}

export async function exerciseRestart401() {
  assert(process.env.DSC_RC2_ARTIFACT);
  assert.match(process.env.DSC_RC2_ARTIFACT_SHA256 ?? "", /^[a-f0-9]{64}$/);
  const owned = createOwnedLiveHost();
  const result = { hostVersion: version };
  let closed;
  const streamDeadline = AbortSignal.timeout(180000);
  try {
    const driver = owned.bootDriver();
    assert.equal(
      driver.env.ELECTRON_RUN_AS_NODE,
      "1",
      "select Desktop CLI on PATH",
    );
    assert.equal(
      (await owned.exec("dsh", ["--version"])).trim().split("\n").at(-1),
      version,
    );
    const candidate = await stageOwnedCandidate(owned);
    result.artifactSha256 = candidate.sha256;
    const name = "owned-rc401-restart",
      initial = await owned.init(name);
    await owned.exec("dsh", [
      "plugin",
      "--profile",
      name,
      "add",
      "file:" + candidate.file,
    ]);
    const profile = owned.profilePath("desktop");
    fs.renameSync(initial, profile);
    const file = path.join(profile, "package.json"),
      pkg = JSON.parse(fs.readFileSync(file));
    pkg.dsh.profile.bundles.push("@deepseek-ai/dsh-desktop-host");
    fs.writeFileSync(file, JSON.stringify(pkg));
    fs.appendFileSync(
      path.join(profile, "cordis.patch.yml"),
      "\n" +
        stringify([
          ...[
            "desktop-product-telemetry",
            "product-analytics",
            "remote-config",
            "authentication-token",
          ].map((id) => ({ id, disabled: true })),
          {
            insert: [
              {
                id: "dsc-restart",
                name: fileURLToPath(
                  new URL("./rc401-restart-fixture.mjs", import.meta.url),
                ),
              },
            ],
          },
        ]),
    );
    const first = await generation(
      owned,
      driver,
      profile,
      async ({ control, status, get, cookie, refresh }) => {
        const at = await refresh();
        await control("inspect");
        assert.equal(await status("/dsc-enable-stream"), 204);
        assert.equal(await status("/api/dsc-probe"), 204);
        const response = await get("/api/dsc-stream", cookie, streamDeadline);
        assert.equal(response.status, 200);
        const reader = response.body.getReader();
        assert.match(
          new TextDecoder().decode((await reader.read()).value),
          /admitted/,
        );
        let ended = false;
        const markEnded = () => {
          ended = true;
        };
        closed = reader.closed.then(markEnded, markEnded);
        const start = performance.now();
        await control("lock");
        result.drainMs = Math.round(performance.now() - start);
        assert(result.drainMs >= 1800 && result.drainMs < deadline);
        result.lockedStatus = await status("/api/dsc-probe");
        assert.equal(result.lockedStatus, 503);
        await control("unlock");
        result.unlockedStatus = await status("/api/dsc-probe");
        assert.equal(result.unlockedStatus, 204);
        await control("lock");
        assert.equal(ended, false);
        return { cookie, at };
      },
    );
    await closed;
    streamDeadline.throwIfAborted();
    result.streamClosed = true;
    await generation(owned, driver, profile, async ({ status, refresh }) => {
      result.previousCredential = await status(report, first.cookie);
      assert.equal(result.previousCredential, 401);
      assert((await refresh()) > first.at);
      result.refreshed = true;
    });
    verifiedArchive(candidate.file, candidate.sha256);
  } finally {
    await owned.cleanup();
  }
  assert(!fs.existsSync(owned.root));
  return { ...result, cleanExits: 2, cleaned: true, ok: true };
}
if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await exerciseRestart401(), null, 2));
