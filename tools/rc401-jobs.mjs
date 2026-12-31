// Run with a trusted, isolated 0.4.0 rc.1–2 npm host. Executes only fixed local shell commands.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import os from "node:os";
const host = path.resolve(process.argv[2]);
const req = createRequire(path.join(host, "package.json"));
const version = process.env.DSC_ACCEPTANCE_DSH_VERSION ?? "0.4.0-rc.1";
assert(["0.4.0-rc.1", "0.4.0-rc.2"].includes(version));
function fileFor(id, file) {
  const pkg = path.join(host, "node_modules", "@deepseek-ai", id);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(pkg, "package.json"))).version,
    version,
  );
  return path.join(pkg, file);
}
function load(id) {
  const p = req.resolve("@deepseek-ai/" + id);
  assert.ok(p.startsWith(host + path.sep));
  if (id.startsWith("dsh-")) fileFor(id.split("/")[0], "");
  return import(pathToFileURL(p));
}
// Expose the exact shipped projection; UI hook and rendering dependencies are not called.
const source = fs.readFileSync(
  fileFor("dsh-client-ui-jobs", "lib/client.js"),
  "utf8",
);
const hash = createHash("sha256").update(source).digest("hex");
assert.equal(
  hash,
  "a24ea790e2e3c17c7e9eb4f844aecdc1677785bc5fbcd6b1ea60050967249291",
);
let activities;
Function(
  "window",
  source.replace(
    "exports.apply=",
    "exports.jobActivities=jobActivities;exports.apply=",
  ),
)({
  __ModuleLoader__: {
    load({ factory }) {
      activities = factory(() => ({})).jobActivities;
    },
  },
});
assert.equal(typeof activities, "function");
const { Context } = await load("cordis");
const { ToolStep } = await load("dsh-tools/pipeline");
const { JobController } = await load("dsh-api-job-controller");
const summary = [];
for (const name of process.argv.slice(3).length
  ? process.argv.slice(3)
  : ["bash"]) {
  assert(["bash", "pwsh"].includes(name));
  const ctx = new Context();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-401-job-"));
  const control = new AbortController();
  try {
    ctx.provide("workingDirectory", {
      get: () => cwd,
      ensure: async () => cwd,
    });
    for (const id of [
      "session-data-persisted",
      "session-projection",
      "system-prompt",
      "tools",
      "tool-registry-native",
      "jobs-local",
      "subprocess-local",
      "shell-env",
    ]) {
      const m = await load("dsh-" + id);
      await ctx.plugin(m.default ?? m);
    }
    const executor = await load("dsh-" + name + "-local");
    await ctx.plugin(executor.default ?? executor.PwshLocalExecutor, {
      timeoutMs: 15000,
      graceMs: 200,
    });
    await ctx.plugin(await load("dsh-tool-" + name), {
      enableRunInBackground: true,
      promoteOnTimeout: true,
    });
    const owner = "probe";
    const agent = {
      ctx,
      id: owner,
      session: {
        id: owner,
        header: { cwd },
        seq: 0,
        head: 0,
        length: 0,
        snapshotEvents() {
          return [];
        },
        append() {},
      },
    };
    ctx.provide("agents", { get: (id) => (id === owner ? agent : undefined) });
    await ctx.plugin(await load("dsh-tool-jobs"));
    const signal = AbortSignal.any([
      control.signal,
      AbortSignal.timeout(20000),
    ]);
    const invoke = async (tool, args, id) => {
      const { results } = await ctx.tools.execute({
        agent,
        toolStep: ToolStep.capture(ctx.tools, agent),
        calls: [{ id, name: tool, arguments: JSON.stringify(args) }],
        signal,
      });
      const result = results[0].result;
      assert.equal(result.isError, false, JSON.stringify(result.error));
      return result.value;
    };
    const events = [];
    const registered = Promise.withResolvers();
    const off = ctx.jobs.events.subscribe({ owners: "all" }, (event) => {
      events.push(event);
      if (event.type === "registered" && event.job.attached)
        registered.resolve(event.job);
    });
    const description = "Check owned command timeout promotion";
    const command =
      name === "bash"
        ? "echo READY; sleep 4"
        : "Write-Output READY; Start-Sleep 4";
    const result = invoke(
      name,
      { command, description, timeoutMs: 1800 },
      "promoted",
    );
    const attached = await Promise.race([
      registered.promise,
      result.then(() => {
        throw Error("foreground job was never registered");
      }),
    ]);
    const id = attached.id;
    assert.throws(() => ctx.jobs.detach(id, "other"));
    assert.equal(ctx.jobs.get(id, owner).attached, true);
    const stream = JobController.prototype.list.call(
      { ctx, observeFlushMs: 1 },
      { sessionId: owner },
      signal,
    );
    const rows = async () => {
      const frame = await stream.next();
      assert.equal(frame.value.type, "rows");
      return frame.value.jobs;
    };
    assert.deepEqual(await rows(), []);
    assert.deepEqual(await invoke("job_list", {}, "before"), []);
    const promoted = await result;
    assert.equal(promoted.kind, "promoted");
    assert.equal(promoted.jobId, id);
    ctx.jobs.detach(id, owner);
    const detached = events.filter((e) => e.type === "detached");
    assert.equal(detached.length, 1);
    assert.equal(detached[0].job.id, id);
    assert(!detached[0].job.attached);
    const visible = await rows();
    assert.deepEqual(
      visible.map((j) => j.id),
      [id],
    );
    assert.deepEqual(
      (await invoke("job_list", {}, "after")).map((j) => j.id),
      [id],
    );
    const options = { mayKill: false, t: (key) => key };
    const [row] = activities(visible, options);
    assert.equal(row.text, description);
    assert.equal(row.details.title, description);
    assert.equal(row.status, "running");
    const [fallback] = activities(
      [{ ...visible[0], description: undefined }],
      options,
    );
    assert.equal(fallback.text, command);
    assert.equal(fallback.details.title, "hover.title." + name);
    const done = await ctx.jobs.wait(id, 9000, owner, signal);
    assert.equal(done.status, "completed");
    const finished = await rows();
    assert.deepEqual(
      finished.map((j) => j.id),
      [id],
    );
    assert.equal(activities(finished, options)[0].status, "done");
    ctx.jobs.remove(id, owner);
    assert.deepEqual(await rows(), []);
    await stream.return();
    off();
    summary.push({
      name,
      foregroundHidden: true,
      foreignDetachRejected: true,
      detached: detached.length,
      visible: visible.length,
      descriptionFirst: true,
      fallback: true,
      removed: true,
    });
  } finally {
    control.abort();
    await ctx.fiber.dispose();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ version, hash, summary, ok: true }));
