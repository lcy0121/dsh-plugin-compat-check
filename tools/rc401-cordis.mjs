// Run against an isolated official Cordis 4.3 installation, e.g. an unpacked rc.1 host.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setImmediate } from "node:timers/promises";

assert.equal(
  process.argv.length,
  3,
  "Usage: node tools/rc401-cordis.mjs <trusted prefix>",
);
const host = path.resolve(process.argv[2]);
const req = createRequire(path.join(host, "package.json"));
const id = "@deepseek-ai/cordis";
const file = req.resolve(id);
assert.ok(
  file.startsWith(host + path.sep),
  "Cordis resolved outside the supplied prefix",
);
const version = req(id + "/package.json").version;
assert.match(version, /^4\.3\.\d+$/);
const { Context } = await import(pathToFileURL(file));
const root = new Context();
const timeline = [];
try {
  const timerFile = req.resolve("@deepseek-ai/cordis-plugin-timer");
  assert.ok(timerFile.startsWith(host + path.sep));
  const { TimerService } = await import(pathToFileURL(timerFile));
  await root.plugin(TimerService);
  let timed = false;
  await root.inject(["std:timer"], async (ctx) => {
    assert.equal(typeof ctx.get("std.timer").timeout, "function");
    await ctx.timeout(1);
    await new Promise((resolve) => {
      const cancel = ctx.interval(() => {
        cancel();
        resolve();
      }, 1);
    });
    timed = true;
  });
  assert.equal(timed, true);
  const event = Symbol("probe");
  const sequence = [];
  root.on(event, () => sequence.push("ordinary"));
  root.on(event, () => sequence.push("legacy"), true);
  root.once(event, () => sequence.push("first"), { prepend: true });
  root.emit(event);
  root.emit(event);
  assert.deepEqual(sequence, [
    "first",
    "ordinary",
    "legacy",
    "ordinary",
    "legacy",
  ]);

  root.provide("probe:current", 1);
  root.provide("probe.legacy", 2);
  let activated = false;
  const fiber = root.inject(["probe.current", "probe:legacy"], (ctx) => {
    assert.equal(ctx.get("probe.current"), 1);
    assert.equal(ctx.get("probe:legacy"), 2);
    ctx.effect(() => () => timeline.push("disposed"));
    activated = true;
  });
  await fiber;
  assert.equal(activated, true);
  const signal = fiber.signal;
  assert.equal(signal.aborted, false);
  signal.addEventListener("abort", () => timeline.push("aborted"), {
    once: true,
  });
  const gate = Promise.withResolvers();
  const task = fiber.task(async () => {
    await gate.promise;
    timeline.push("settled");
  });
  const disposing = fiber.dispose();
  await setImmediate();
  const pending = timeline.slice();
  gate.resolve();
  await Promise.all([task, disposing]);
  assert.equal(signal.aborted, true);
  assert.deepEqual(pending, ["aborted"]);
  assert.deepEqual(timeline, ["aborted", "settled", "disposed"]);
  assert.throws(() => fiber.task(() => {}), { code: "INACTIVE_EFFECT" });
} finally {
  await root.fiber.dispose();
}
console.log(
  JSON.stringify({
    ok: true,
    cordis: version,
    timerHelpers: true,
    listenerOrder: true,
    serviceAliases: true,
    timeline,
  }),
);
