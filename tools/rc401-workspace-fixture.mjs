/** Run inside a disposable DSH Web profile, without user sessions or model calls. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { runFixture } from "./rc401-fixture.mjs";
export const apply = runFixture(probeWorkspace);
export const inject = [
  "workspaceFiles",
  "loader",
  "workspaceRegistry",
  "sessionController",
  "sessionPersistence",
  "sessionSearch",
];
export async function probeWorkspace(ctx, { cwd }) {
  const dirs = ["first", "second"].map((name) => {
    const dir = path.join(cwd, name);
    fs.mkdirSync(dir);
    return fs.realpathSync(dir);
  });
  const registry = ctx.workspaceRegistry;
  const first = await registry.create(dirs[0], "duplicate");
  const second = await registry.create(dirs[1], "duplicate");
  assert.equal(first.title, second.title);
  assert.notEqual(first.id, second.id);
  await registry.environments.setResources(
    second.defaultEnvironmentId,
    dirs.map((path) => ({ kind: "dir", path })),
  );
  for (const entity of [first, second]) {
    assert.equal(registry.get(entity.id).id, entity.id);
    assert.equal(
      registry.environments.mainDirectory(entity.defaultEnvironmentId),
      dirs[0],
    );
    assert.equal("path" in entity, false);
    assert.equal("status" in entity, false);
  }
  const matches = await registry.findByMainDirectory(dirs[0]);
  assert.deepEqual(
    new Set(matches.map((w) => w.id)),
    new Set([first.id, second.id]),
  );
  assert.deepEqual(
    registry.environments
      .require(second.defaultEnvironmentId)
      .resources.map((r) => r.path),
    dirs,
  );
  const persistence = ctx.sessionPersistence;
  assert.equal(persistence.capabilities().delete, true);
  const id = randomUUID();
  const scope = {
    sessionId: id,
    roots: dirs.map((rootDir) => ({ host: { kind: "local" }, rootDir })),
  };
  const file = path.join(dirs[1], "sample.txt");
  fs.writeFileSync(file, "owned", { flag: "wx" });
  const signal = AbortSignal.timeout(10000);
  await ctx.workspaceFiles.stat(scope, { path: file }, signal);
  await assert.rejects(
    ctx.workspaceFiles.stat(
      scope,
      { path: file, hostId: "non-member" },
      signal,
    ),
    { code: "workspace-file/host-not-authorized" },
  );
  await assert.rejects(
    ctx.workspaceFiles.stat(scope, { path: "relative" }, signal),
    { code: "gateway/bad-request" },
  );
  const held = await persistence.reserveDeletion(id);
  try {
    assert.equal(typeof held.delete, "function");
    assert.equal(await persistence.stat(id), undefined);
  } finally {
    await held.release();
  }
  await (await persistence.reserveDeletion(id)).release();
  assert.equal(typeof ctx.sessionController.fork, "function");
  assert.equal(typeof ctx.sessionController.forkSession, "function");
  assert.equal(typeof ctx.sessionController.searchStream, "function");
  assert.equal(typeof ctx.sessionController.search, "undefined");
  assert.equal(typeof ctx.sessionSearch.search, "function");
  const frames = [];
  for await (const frame of ctx.sessionController.searchStream(
    { query: id, archived: "include" },
    AbortSignal.timeout(12000),
  ))
    frames.push(frame.type);
  assert.deepEqual(frames, ["done"]);
  await assert.rejects(
    ctx.sessionController.forkSession(id, () =>
      assert.fail("planner reached without source"),
    ),
    { code: "session/not-found" },
  );
  const stop = [id, randomUUID()];
  const seen = [];
  const off = ctx.on("workspace/session-stop", ({ sessionIds }) => {
    seen.push(...sessionIds);
  });
  try {
    await ctx.parallel("workspace/session-stop", { sessionIds: stop });
  } finally {
    off();
  }
  assert.deepEqual(seen, stop);
  return {
    sameTitleAndMainDirectory: matches.length,
    resources: dirs.length,
    unauthorizedHostRejected: true,
    reservationReleased: true,
    forkWithoutSource: "session/not-found",
    searchFrames: frames,
    stopCount: seen.length,
  };
}
