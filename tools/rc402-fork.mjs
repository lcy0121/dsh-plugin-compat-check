#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { createOwnedLiveHost, poll } from "./owned-live-host.mjs";
import { installRc3Fixture } from "./rc3-fixture.mjs";
import { configureChineseBrowser } from "./browser-session.mjs";
import { sourceId, turns, checkBoundary } from "./rc402-fork-fixture.mjs";

const owned = createOwnedLiveHost();
const version = "0.4.0-rc.2";
const result = { version };
try {
  const name = "fork402";
  assert.equal(
    (await owned.exec("dsh", ["--version"])).trim().split("\n").at(-1),
    version,
  );
  result.carrier = owned.bootDriver().env.ELECTRON_RUN_AS_NODE
    ? "desktop"
    : "npm";
  const profile = await owned.init(name);
  installRc3Fixture(profile, { dsh: version, registry: true });
  const cwd = path.join(profile, "fork-workspace");
  fs.mkdirSync(cwd);
  fs.appendFileSync(
    path.join(profile, "cordis.patch.yml"),
    "\n" +
      stringify([
        { id: "desktop-product-telemetry", disabled: true },
        { id: "product-analytics", disabled: true },
        {
          insert: [
            {
              id: "owned-fork",
              name: fileURLToPath(
                new URL("./rc402-fork-fixture.mjs", import.meta.url),
              ),
              config: { cwd },
            },
          ],
        },
      ]),
  );
  const host = await owned.boot(name);
  assert(host.url);
  const read = async (key) => {
    const file = path.join(cwd, key + ".json");
    await poll(() => fs.existsSync(file), "Missing " + key);
    return JSON.parse(fs.readFileSync(file, "utf8"));
  };
  const ready = await read("ready");
  assert(!ready.error, ready.error);
  const { ends } = turns(0);
  assert.deepEqual(ready.ends, ends);
  const seen = new Set();
  const verify = async (id, turn) => {
    assert.match(id, /^session-[0-9a-f-]{36}$/);
    assert(!seen.has(id), "expected a new fork child");
    seen.add(id);
    return checkBoundary(await read(id), turn);
  };
  for (const [i, id] of ready.api.entries()) await verify(id, i + 1);
  result.api = ["fork", "forkSession"];
  const chrome = await owned.openChrome(
    process.env.DSC_CHROME ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  );
  await configureChineseBrowser(chrome);
  const size = (width, height) =>
    chrome.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  await size(1280, 720);
  await chrome.send("Runtime.enable");
  await chrome.send("Page.enable");
  await chrome.send("Page.navigate", { url: host.url });
  const evaluate = async (expression) => {
    const value = await chrome.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (value.exceptionDetails)
      throw Error(
        value.exceptionDetails.exception?.description || "Evaluation failed",
      );
    return value.result?.value;
  };
  const wait = (expr, label) =>
    poll(() => evaluate("Boolean(" + expr + ")"), label);
  const button = (label) =>
    `[...document.querySelectorAll('button,[role=tab]')].find(e=>e.innerText===${JSON.stringify(label)})`;
  await wait(button("继续"), "welcome");
  await evaluate(button("继续") + ".click()");
  await wait("window.__DSC_RC3__", "bridge");
  const c = "window.__DSC_RC3__";
  const selected = `Object.values(${c}.sessions.list.getSnapshot().byId).find(r=>r.retainedBy.mainView>0)?.id`;
  const source = JSON.stringify(sourceId);
  result.forks = [];
  for (const turn of [4, 5, 3, 2, 1]) {
    await evaluate(c + ".uiWorkspace.openSession(" + source + ")");
    await wait(selected + "===" + source, "select source");
    const button = `document.querySelector('[data-turn-tail="${turn}"] button[aria-label="在新对话中分支"]')`;
    await wait(
      `document.body.innerText.includes('Question ${turn}')`,
      "turn ready",
    );
    if (turn === 5) {
      assert(!(await evaluate("Boolean(" + button + ")")));
      continue;
    }
    await wait(button, "branch button");
    const disabled = await evaluate(button + ".getAttribute('aria-disabled')");
    assert.equal(disabled, turn === 4 ? "true" : null);
    if (turn === 4) {
      assert(
        await evaluate(
          "Boolean(document.getElementById(" +
            button +
            ".getAttribute('aria-describedby'))?.textContent)",
        ),
        "missing unavailable reason",
      );
      continue;
    }
    await evaluate(button + ".click()");
    const child = await poll(async () => {
      const id = await evaluate(selected);
      return id && id !== sourceId && id;
    }, "child not selected");
    result.forks.push({ turn, atSeq: await verify(child, turn) });
  }
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(profile, "rc3-network.json"), "utf8"))
      .productionRequests,
    0,
  );
  result.noReply = "absent";
  result.crash = "disabled";
} finally {
  await owned.cleanup();
}
assert(!fs.existsSync(owned.root));
console.log(JSON.stringify({ ...result, ok: true, cleaned: true }));
