import assert from "node:assert/strict";
import { test } from "node:test";
import { childNodes, parseSource } from "../lib/syntax.mjs";
import { inspectWorkspace } from "../lib/rc401-workspace.mjs";

function inspect(source) {
  const { ast, error } = parseSource(source, "plugin.ts");
  assert.equal(error, null);
  const stack = [ast];
  const result = [];
  while (stack.length) {
    const node = stack.pop();
    const warning = inspectWorkspace(
      node,
      (id) => id.type === "Identifier" && id.name === "ctx",
    );
    if (warning) result.push(warning);
    stack.push(...childNodes(node).reverse());
  }
  return result;
}

test("Workspace entities lost path/status; WorkspaceView and directory lookup remain usable", () => {
  const warnings = inspect(`
    ctx.workspaceRegistry.get(workspaceId)?.path;
    (await ctx.workspaceRegistry.resolveByPath(dir))?.status();
    ctx.workspaceRegistry.resolveBySession(id)!.path;
    ctx.workspaceRegistry.findByMainDirectory(dir);
    ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId);
    ctx.workspaceRegistry.environments.setResources(id,[{kind:"dir",path:a},{kind:"dir",path:b}]);
    ctx.workspaces.get(workspaceId)?.path;
    other.workspaceRegistry.get(id).path;
  `);
  assert.deepEqual(
    warnings.map((w) => w.method),
    ["path", "status", "path"],
  );
  for (const w of warnings) assert.match(w.message, /workspaceId/);
});

test("six Workspace Files locations use optional hostId and absolute paths, with the readBytes exception", () => {
  for (const method of [
    "read",
    "readBytes",
    "stat",
    "list",
    "search",
    "changes",
  ]) {
    const warnings = inspect(`
      ctx.workspaceFiles.${method}(scope, "/private/fixture");
      ctx.remote.workspaceFiles.${method}(id,{path:"relative"});
      ctx.remote.workspaceFiles.${method}(id,{path:"/data/x",hostId:remoteId});
      ctx.workspaceFiles.${method}(scope,{path:"C:/data/x"});
      ctx.workspaceFiles.${method}(scope,{path:somePath});
      ctx.workspaceFiles.${method}(scope,{...opts});
    `);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0].message, /hostId/);
    assert.match(warnings[1].message, /绝对路径/);
    assert.ok(!JSON.stringify(warnings).includes("/private/fixture"));
  }
  assert.equal(
    inspect(`ctx.workspaceFiles.readBytes(s,{path:'x'},{baseFile:'relative'})`)
      .length,
    1,
  );
  assert.deepEqual(
    inspect(`
    ctx.workspaceFiles.readBytes(s,{path:'x'},{baseFile:'/base'});
    ctx.remote.workspaceFiles.readBytes(s,{path:'x'},options);
    ctx.remote.workspaceFiles.readBytes(s,{path:'x'},{...opts});
    ctx.workspaceFiles.stat(...args);
    other.workspaceFiles.read(s,'bad');
  `),
    [],
  );
});

test("session-stop takes sessionIds for archive and deletion; other workspace events are unchanged", () => {
  const warnings = inspect(`
    ctx.on('workspace/session-stop',({sessionId: id})=>release(id));
    ctx.once('workspace/session-stop',function ({sessionId}){});
    ctx.parallel('workspace/session-stop',{sessionId});
    ctx.on('workspace/session-stop',({sessionIds})=>sessionIds.forEach(release));
    ctx.parallel('workspace/session-stop',{sessionIds:[root,child]});
    ctx.on('workspace/session-archived',({sessionId})=>{});
    ctx.on(name,({sessionId})=>{});
  `);
  assert.deepEqual(
    warnings.map((w) => w.method),
    ["on", "once", "parallel"],
  );
  for (const w of warnings) assert.match(w.message, /sessionIds/);
});

test("session fork, persistence reservation and streaming search have distinct contracts", () => {
  assert.deepEqual(
    inspect(`
    ctx.sessionController.fork({sessionId,atSeq:0});
    ctx.remote.session.fork({sessionId});
    ctx.sessionController.forkSession(id,planner);
    ctx.sessions.fork(id);
    if (ctx.sessionPersistence.capabilities().delete) {
      const reservation=await ctx.sessionPersistence.reserveDeletion(id);
      await reservation.release();
    }
    ctx.sessionSearch.search(query);
    ctx.remote.session.searchStream({query,archived:'include'},signal);
    ctx.sessions.searchStream(request);
    ctx.sessionQuery.searchSessions(request);
    ctx.remote.workspaceFiles.search(id,{path:'/root'},query);
  `),
    [],
  );
  const warnings = inspect(`
    ctx.sessionController.fork("secret");
    ctx.remote.session.fork({atSeq:0});
    ctx.sessionController.forkSession(id);
    ctx.sessionPersistence.reserveDeletion();
    ctx.remote.session.search({query});
    ctx.sessionController.search(request);
    ctx.sessions.search(request);
  `);
  assert.deepEqual(
    warnings.map((w) => w.method),
    [
      "fork",
      "fork",
      "forkSession",
      "reserveDeletion",
      "search",
      "search",
      "search",
    ],
  );
  assert.match(warnings[3].message, /capabilities/);
  assert.ok(warnings.slice(4).every((w) => w.message.includes("searchStream")));
});

test("Forge domains, all six renamed methods, and unrelated receivers stay separate", () => {
  for (const [old, dest] of Object.entries({
    watch: "status.watch",
    merge: "actions.merge",
    commits: "code.commits",
    addComment: "discussion.addComment",
    readReview: "review.read",
    writeReview: "review.write",
    submitReview: "review.submit",
    viewerSources: "viewer.sources",
    listForViewer: "viewer.list",
    countForViewer: "viewer.count",
  })) {
    const warnings = inspect(`
      ctx.forge?.["${old}"](id);
      ctx.forge.${dest}(id);
      other.forge.${old}(id);
      ctx.forgePanel.${old}(id);
    `);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].message.includes("ctx.forge." + dest));
    assert.ok(warnings[0].message.includes("forge:" + dest.split(".")[0]));
  }
  assert.deepEqual(
    inspect(`
    ctx.forge.register(provider);
    ctx.forge.findByHead(repo,head,signal);
    ctx.forge.readiness(repo);
    ctx.forge[dynamic]();
    ctx.forge.constructor();
  `),
    [],
  );
});

test("worktree creation moved, while one-argument request and restore remain on forgePanel", () => {
  const warnings = inspect(`
    ctx.remote.forgePanel.requestWorktree(id,from,name);
    ctx.forgePanel.worktreeCleanup(id);
    ctx.forgePanel.requestWorktree(id);
    ctx.forgePanel.restoreWorktree(id);
    ctx.forgePanel.requestWorktree(...args);
    ctx.remote.worktreeUi.requestWorktree(id,from,name);
    ctx.worktrees.request(id,opts);
  `);
  assert.deepEqual(
    warnings.map((w) => w.method),
    ["requestWorktree", "worktreeCleanup"],
  );
  for (const w of warnings) assert.match(w.message, /worktreeUi/);
});
