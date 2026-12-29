import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import { test } from "node:test";
import { waitDesktopReply } from "../tools/rc401-restart.mjs";

test("rc.1 update control ignores stale responses and unrelated IPC", async () => {
  const child = new EventEmitter();
  const pending = waitDesktopReply(child, "lock", 7);
  child.emit("message", null);
  child.emit("message", { type: "quit-inspection", requestId: 7 });
  child.emit("message", { type: "update-tasks", requestId: 6 });
  const answer = { type: "update-tasks", requestId: 7, work: null };
  child.emit("message", answer);
  assert.equal(await pending, answer);
  assert.deepEqual(child.eventNames(), []);
});

test("rc.1 graceful handoff requires shutdown acknowledgement and a clean exit", async () => {
  for (const [ack, code, signal, ok] of [
    [false, 0, null, false],
    [true, null, "SIGTERM", false],
    [true, 1, null, false],
    [true, 0, null, true],
  ]) {
    const child = new EventEmitter();
    const pending = waitDesktopReply(child, "shutdown");
    if (ack) child.emit("message", { type: "shutdown-complete" });
    child.emit("exit", code, signal);
    if (ok) await pending;
    else await assert.rejects(pending, /exited before completion/);
    assert.deepEqual(child.eventNames(), []);
  }
});

test("rc.1 controls time out, discard fatal IPC details and detach their listeners", async () => {
  const child = new EventEmitter();
  await assert.rejects(waitDesktopReply(child, "lock", 2, 5), /timed out/);
  assert.deepEqual(child.eventNames(), []);
  const pending = waitDesktopReply(child, "ready");
  child.emit("message", { type: "fatal", message: "private contents" });
  await assert.rejects(pending, {
    message: "Desktop Host reported a fatal error",
  });
  assert.deepEqual(child.eventNames(), []);
});
