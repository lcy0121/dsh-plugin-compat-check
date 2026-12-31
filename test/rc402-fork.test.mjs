import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBoundary, turns } from "../tools/rc402-fork-fixture.mjs";

test("rc.2 fork fixture separates stopped work, interrupted turns and no reply", () => {
  const { seed, ends } = turns(100);
  const events = (turn) => seed.filter((e) => e.data.turn === turn);
  assert.deepEqual(
    ends.map((seq) => seed[seq].data.reason),
    [
      { kind: "completed" },
      { kind: "completed" },
      { kind: "aborted", reason: { kind: "user" } },
      { kind: "interrupted" },
      { kind: "aborted", reason: { kind: "user" } },
    ],
  );
  const replies = (turn) =>
    events(turn).filter(
      (e) =>
        e.type === "assistant/message" &&
        e.data.message.content.some((c) => c.type === "text"),
    );
  for (const turn of [2, 3, 4]) {
    const reply = replies(turn)[0];
    const tool = events(turn).find((e) => e.type === "tool/result");
    assert(reply.seq < tool.seq && tool.seq < ends[turn - 1]);
  }
  const partial = events(3).find(
    (e) => e.type === "assistant/message" && e.data.interrupted,
  );
  assert.equal(partial.data.message.content[0].type, "reasoning");
  assert(partial.seq > replies(3)[0].seq);
  assert.equal(replies(5).length, 0);
});

test("fork children must inherit through turn/end, not an earlier answer or a later turn", () => {
  const { seed, ends } = turns(200);
  for (const turn of [1, 2, 3]) {
    const end = ends[turn - 1];
    const copy = seed.slice(0, end + 1);
    assert.equal(checkBoundary(copy, turn), end);
    assert.throws(
      () => checkBoundary(copy.slice(0, -1), turn),
      assert.AssertionError,
    );
    assert.throws(
      () => checkBoundary(seed.slice(0, end + 2), turn),
      assert.AssertionError,
    );
    const changed = structuredClone(copy);
    changed.at(-1).data.reason = { kind: "interrupted" };
    assert.throws(() => checkBoundary(changed, turn), assert.AssertionError);
  }
});
