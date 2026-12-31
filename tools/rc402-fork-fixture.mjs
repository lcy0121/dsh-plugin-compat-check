// Synthetic stored events only. No tools, models or prompts are executed.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

import { createFixtureSession } from "./rc3-fixture.mjs";

export const sourceId = "owned-turn-boundaries";
export function turns(time) {
  const seed = [];
  const add = (type, data, extra = {}) =>
    seed.push({
      type,
      data,
      time: time + seed.length,
      seq: seed.length,
      ...extra,
    }) - 1;
  const ends = [];
  for (const [i, kind] of [
    "completed",
    "completed",
    "aborted",
    "interrupted",
    "aborted",
  ].entries()) {
    const turn = i + 1;
    let step = 1;
    const append = { surfaceOp: "append" };
    const msg = (role, content, source = { kind: role }) => ({
      id: "owned-" + seed.length,
      role,
      content,
      source,
    });
    const text = (text) => ({ type: "text", text });
    const assistant = (content, extra = {}) =>
      add(
        "assistant/message",
        {
          turn,
          step,
          message: msg("assistant", content, {
            kind: "model",
            provider: "owned",
            model: "owned",
          }),
          stream: [],
          ...extra,
        },
        append,
      );
    add("turn/start", { turn });
    add("step/start", { turn, step });
    if (turn === 1)
      add(
        "system/message",
        { turn, step, message: msg("system", [], { kind: "system-prompt" }) },
        append,
      );
    add("user/message", msg("user", [text("Question " + turn)]), append);
    if (turn === 1) assistant([text("Answer 1")]);
    if (turn >= 2 && turn <= 4) {
      const callId = "owned-call-" + turn;
      const params = { name: "owned_test", arguments: "{}" };
      assistant([
        text("Answer " + turn),
        { type: "tool-call", id: callId, ...params },
      ]);
      const call = add("tool/call", { turn, step, callId, ...params });
      add(
        "tool/result",
        {
          turn,
          step,
          message: {
            ...msg("tool", [text("done")], { kind: "tool", callId }),
            toolCallId: callId,
          },
        },
        { ...append, sourceEventSeqs: [call] },
      );
      if (turn === 3) {
        add("step/end", { turn, step });
        add("step/start", { turn, step: ++step });
        assistant([{ type: "reasoning", text: "Owned partial" }], {
          interrupted: true,
        });
      }
    }
    add("step/end", { turn, step });
    const reason =
      kind === "aborted" ? { kind, reason: { kind: "user" } } : { kind };
    ends.push(add("turn/end", { turn, reason }));
  }
  return { seed, ends };
}

// Verify the complete inherited prefix, not just the visible message or turn number.
// Fresh children may already have events such as a new title, but no extra turn.
export function checkBoundary(events, turn) {
  const { ends, seed } = turns(0);
  const end = ends[turn - 1];
  assert(Number.isSafeInteger(end));
  const inherited = events.filter(
    (e) => e.seq <= end || e.type.startsWith("turn/"),
  );
  const shape = ({ type, seq, data }) => ({
    type,
    seq,
    turn: data.turn,
    reason: data.reason,
  });
  assert.deepEqual(inherited.map(shape), seed.slice(0, end + 1).map(shape));
  return end;
}

export const inject = [
  "agents",
  "appReady",
  "sessionData",
  "workspaceRegistry",
  "sessionController",
];
export function apply(ctx, { cwd }) {
  const write = (key, record) => {
    const file = path.join(cwd, key + ".json");
    fs.writeFileSync(file + ".tmp", JSON.stringify(record), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(file + ".tmp", file);
  };
  ctx.on("session/created", async (session) => {
    if (!/^session-[0-9a-f-]{36}$/.test(session.id)) return;
    const events = await session.readEvents(0, session.seq);
    write(
      session.id,
      events.map(({ seq, type, data }) => ({
        seq,
        type,
        data: { turn: data.turn, reason: data.reason },
      })),
    );
  });
  ctx.effect(() =>
    ctx.appReady.onReady(async () => {
      try {
        const workspace = await ctx.workspaceRegistry.create(cwd, "Owned fork");
        const { seed, ends } = turns(Date.now() - 1000);
        const handle = await createFixtureSession(
          ctx,
          { sessionId: sourceId, meta: { cwd }, seed, agentOptions: {} },
          true,
        );
        ctx.effect(() => () => handle.dispose());
        await workspace.attachSession(handle.agent.id);
        const controller = ctx.sessionController;
        await assert.rejects(
          controller.fork({ sessionId: sourceId, atSeq: -1 }),
          { code: "gateway/bad-request" },
        );
        await assert.rejects(
          controller.forkSession("not-a-source", () =>
            assert.fail("missing source passed to planner"),
          ),
          { code: "session/not-found" },
        );
        const first = await controller.fork({
          sessionId: sourceId,
          atSeq: ends[0],
        });
        const second = await controller.forkSession(sourceId, (obs) => {
          assert.equal(obs.header.id, sourceId);
          return { cut: { kind: "exact", seq: ends[1] } };
        });
        write("ready", { api: [first.sessionId, second.sessionId], ends });
      } catch (e) {
        write("ready", { error: String(e.stack ?? e).slice(0, 800) });
      }
    }),
  );
}
