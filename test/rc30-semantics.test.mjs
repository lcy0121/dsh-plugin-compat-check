import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { parse } from "@babel/parser";
import { validateSemanticBaselines } from "../lib/api-semantics.mjs";
import { openSourceArchive, sha256 } from "../tools/catalog/source-archive.mjs";

const rule = (file) =>
  JSON.parse(fs.readFileSync(new URL("../rules/" + file, import.meta.url)));
const version = "0.3.0-rc.2",
  rules = rule("severity.json");
const review = rule("dsh-" + version + "-semantics-review.json");
const { agentLoop } = review;
const archive =
  process.env.DSC_RC30_2_SOURCE_ARCHIVE ||
  "tmp/028-development/inputs/0.3.0-rc.2.tgz";
const rc1 =
  process.env.DSC_RC30_1_SOURCE_ARCHIVE ||
  "tmp/028-development/inputs/0.3.0-rc.1.tgz";
const skip = !process.env.DSC_RC30_2_SOURCE_ARCHIVE && !fs.existsSync(archive);
let source;
function official() {
  source ??= openSourceArchive(archive, version, review.sourceArchiveSha256);
  return source;
}

test("rc.2 reviewed notices and pins belong to this exact source baseline", (t) => {
  const baseline = rules.apiSemantics.baselines[version];
  assert.deepEqual(validateSemanticBaselines(rules), []);
  assert.equal(review.sourceTag, "dsh-v" + version);
  assert.equal(review.sourceArchiveSha256, baseline.sourceArchiveSha256);
  assert.deepEqual(review.sources, baseline.sources);
  assert.deepEqual(review.reviewedContracts, baseline.migrationNotices);
  assert.equal(Object.keys(review.reviewedContracts).length, 38);
  assert.equal(review.sources[agentLoop.path], agentLoop.ignored.sourceSha256);
  const ledger = rule("dsh-" + version + "-review.json");
  assert.equal(ledger.upstream.commit, review.commit);
  assert.equal(ledger.upstream.sourceArchiveSha256, review.sourceArchiveSha256);
  const first = ledger.comparison.history.find(
    (row) => row.version === agentLoop.rejected.version,
  );
  assert.equal(
    first.sourceArchiveSha256,
    agentLoop.rejected.sourceArchiveSha256,
  );
  assert(
    !Object.hasOwn(rules.apiSemantics.baselines, agentLoop.rejected.version),
  );
  const incomplete = structuredClone(rules);
  delete incomplete.apiSemantics.baselines[version].migrationNotices[
    "host:tools.register"
  ];
  assert(validateSemanticBaselines(incomplete).length > 0);
  // Optional archives add evidence without changing the default TAP count.
  if (process.env.DSC_RC30_1_SOURCE_ARCHIVE || fs.existsSync(rc1)) {
    verifyRejectedStartupSchema();
    t.diagnostic(
      "Verified the rc.1 startup schema rejects agents before activation",
    );
  }
});

// Check implementations, not just the generated list of method names.
function declarations(file, name) {
  const root = parse(official()(file).toString(), {
    sourceType: "module",
    plugins: ["typescript", "decorators-legacy"],
  });
  const type = root.program.body
    .map((n) => n.declaration ?? n)
    .find((n) => n.id?.name === name);
  assert(type, file + " " + name);
  return new Map(
    type.body.body.filter((n) => n.key?.name).map((n) => [n.key.name, n]),
  );
}
test(
  "official rc.2 sources distinguish private, removed, retained and deprecated contracts",
  { skip },
  () => {
    const read = official();
    for (const [file, expected] of Object.entries(review.sources))
      assert.equal(sha256(read(file)), expected, file);
    const member = (api, name) =>
      declarations(review.reviewedContracts["host:" + api].source, name);
    const loop = member("agentLoop.resume", "AgentLoop");
    for (const name of ["createAgent", "resume", "createFromData"])
      assert.equal(loop.get(name).accessibility, "private");
    assert.notEqual(loop.get("create").accessibility, "private");
    const agents = member("agents.create", "AgentRegistry");
    for (const name of ["create", "resume", "createFromData", "get"])
      assert(agents.has(name));
    const sessions = member("sessions.prepare", "SessionStore");
    assert.equal(sessions.get("prepare").params[0].name, "data");
    assert(!sessions.has("create") && !sessions.has("fork"));
    const projections = member(
      "sessionProjections.register",
      "SessionProjectionRegistry",
    );
    for (const name of ["snapshot", "snapshotData"]) {
      assert(
        projections
          .get(name)
          .leadingComments?.some((c) => c.value.includes("@deprecated")),
      );
    }
    for (const name of [
      "getProjections",
      "getProjectionsFromCache",
      "register",
    ])
      assert(projections.has(name));
    for (const name of [
      "cachedSnapshot",
      "checkpoint",
      "hydrate",
      "restore",
      "restoreFloor",
      "viewCheckpoint",
    ])
      assert(!projections.has(name));
    const cache = member(
      "sessionProjectionCache.coldSnapshot",
      "SessionProjectionCache",
    );
    for (const name of [
      "cachedPredecessorTitle",
      "cachedSnapshot",
      "coldSnapshot",
      "hydratePrepared",
    ])
      assert(!cache.has(name));
    const account = member("deepseekAccount.resolveToken", "DeepSeekAccount");
    for (const name of ["resolveToken", "rejectToken"])
      assert.equal(account.get(name).accessibility, "private");
    assert(member("deepseekAuth.authorize", "DeepSeekAuth").has("authorize"));
    const connection = member(
      "connection.requestRejection",
      "HostConnectionHandle",
    );
    assert(connection.has("admit") && !connection.has("requestRejection"));
    const tools = member("tools.register", "ToolsService");
    assert.equal(tools.get("register").params.length, 1);
    for (const name of ["include", "setRoot", "execute"])
      assert(tools.has(name));
    for (const name of [
      "definitions",
      "executable",
      "schemas",
      "resolve",
      "setExecutor",
      "selectExecutor",
    ])
      assert(!tools.has(name));
    assert(
      declarations("packages/core/tools/src/step.ts", "ToolStep").get("capture")
        .static,
    );
    const text = (api) => read(review.reviewedContracts[api].source).toString();
    assert.match(
      text("host:sessions.fork"),
      /fork\(childId: SessionId, options: SessionForkOptions\)/,
    );
    assert.match(
      text("client:uiWorkspace.startSession"),
      /options.whenDraftExists \?\? \(options.clearPreviousDraft === true \? 'replace' : 'keep'\)/,
    );
    assert.match(
      text("client:sessions.retain"),
      /retain\(target: SessionTarget, options: SessionRetainOptions\): SessionReference/,
    );
    assert.match(text("client:slots.register"), /'plugins\.tab':/);
    const renderer = official()(
      "packages/client/ui-renderer/src/client/registry.ts",
    ).toString();
    assert.match(renderer, /module: entryName\(this\.ctx\)/);
    assert.match(renderer, /return fiber\.entry\.options\.name\.replace/);
    const ledger = official()(
      "packages/client/ui-plugin-manager/src/client/config-ledger.ts",
    ).toString();
    assert.match(ledger, /ctx\.slots\.entries\('plugins\.item'\)\.map/);
    assert.match(ledger, /id: entry\.options\.id/);
    assert.doesNotMatch(
      text("client:slots.register"),
      /'settings\.plugins\.tab':/,
    );
    const { startSession, reasoningBody, notices } =
      rules.apiSemantics.baselines[version];
    const options = declarations(startSession.source, "StartSessionOptions");
    const draft = declarations(
      "packages/client/ui-conversation/src/client/contract/input.ts",
      "DraftInitializationOptions",
    );
    const fields = new Map([...options, ...draft]);
    assert.deepEqual(
      [...fields.keys()].sort(),
      Object.keys(startSession.options).sort(),
    );
    const policy = fields.get("whenDraftExists").typeAnnotation.typeAnnotation;
    assert.deepEqual(policy.types.map((t) => t.literal.value).sort(), [
      "append",
      "keep",
      "replace",
    ]);
    const owner = declarations(reasoningBody.source, "ReasoningBodyOwnerProps");
    for (const field of [reasoningBody.rawField, reasoningBody.displayField])
      assert.equal(
        owner.get(field).typeAnnotation.typeAnnotation.type,
        "TSStringKeyword",
      );
    const timer = declarations(
      notices["timer.setTimeout"].source,
      "TimerService",
    );
    for (const name of ["setInterval", "setTimeout"])
      assert(
        timer
          .get(name)
          .leadingComments?.some((c) => c.value.includes("@deprecated")),
      );
  },
);

// Only the pinned schema, its utility modules and AgentLoop enter this
// context. The caller's loader, accounts, filesystem and services are absent.
function agentModule(read, expected) {
  assert.equal(sha256(read(agentLoop.path)), expected);
  class Service {
    static init = Symbol("init");
    constructor(ctx) {
      this.ctx = ctx;
    }
  }
  const modules = new Map([
    ["@deepseek-ai/cordis", { Service, FiberState: {} }],
    ["@deepseek-ai/dsh-agent", {}],
    ["@deepseek-ai/dsh-session-store", {}],
    ["./agent.ts", {}],
    ["./inbox.ts", {}],
    ["./constants.ts", { DEFAULT_MAX_PARALLEL_TOOL_CALLS: 4 }],
  ]);
  const context = vm.createContext({
    AbortController,
    TextEncoder,
    TextDecoder,
  });
  function load(file) {
    const output = { exports: {} };
    const require = (name) => {
      if (modules.has(name)) return modules.get(name);
      let member;
      if (name === "@deepseek-ai/schemastery")
        member = "vendor/schemastery/src/index.ts";
      else if (name === "@deepseek-ai/cosmokit")
        member = "vendor/cosmokit/src/index.ts";
      else if (
        file.startsWith("vendor/cosmokit/") &&
        /^\.\/\w+\.ts$/.test(name)
      )
        member = "vendor/cosmokit/src/" + name.slice(2);
      else throw Error("Unreviewed dependency " + name);
      const value = load(member);
      modules.set(name, value);
      return value;
    };
    // The host can use `using` declarations. Offline checks also run on Node 22.
    const { code } = transformSync(read(file), {
      loader: "ts",
      format: "cjs",
      target: "node22",
    });
    context.module = output;
    context.require = require;
    vm.runInContext(
      "(function(module,require){" + code + "\n})(module,require)",
      context,
      {
        filename: file,
        timeout: 30000,
      },
    );
    return output.exports;
  }
  return { AgentLoop: load(agentLoop.path).AgentLoop, init: Service.init };
}

test(
  "the official rc.2 schema accepts obsolete startup agents and initialization never starts one",
  { skip },
  async () => {
    const { AgentLoop, init } = agentModule(
      official(),
      agentLoop.ignored.sourceSha256,
    );
    for (const [agents, count] of [
      [undefined, 0],
      [null, 0],
      [false, 0],
      [0, 0],
      ["", 0],
      [[], 0],
      [true, 1],
      [1, 1],
      ["fixture", 1],
      [[{ id: "fixture" }, { id: "other" }], 1],
      [{}, 1],
    ]) {
      const warnings = [],
        factories = [];
      const ctx = {
        fiber: {},
        logger: { warn: (m) => warnings.push(m) },
        effect: (cb) => cb(),
        agents: { setFactory: (f) => factories.push(f) },
        sessionProjections: { register: async () => ({}) },
        systemPrompt: { variable() {} },
      };
      const config = AgentLoop.Config({ agents, maxParallelToolCalls: 3 });
      const service = new AgentLoop(ctx, config);
      await service[init]();
      assert.equal(service.config.maxParallelToolCalls.get(), 3);
      assert.equal(warnings.length, count);
      if (count) assert.match(warnings[0], /deprecated and ignored/);
      assert(!Object.hasOwn(service.config, "agents"));
      assert.equal(factories.length, 1);
      assert.deepEqual(Object.keys(factories[0]).sort(), [
        "createAgent",
        "createFromData",
        "resume",
      ]);
    }
  },
);

function verifyRejectedStartupSchema() {
  const { rejected } = agentLoop;
  const read = openSourceArchive(
    rc1,
    rejected.version,
    rejected.sourceArchiveSha256,
  );
  const { AgentLoop } = agentModule(read, rejected.sourceSha256);
  assert.doesNotThrow(() => AgentLoop.Config({}), "rc.1 missing agents");
  assert.doesNotThrow(
    () => AgentLoop.Config({ agents: null }),
    "rc.1 null agents",
  );
  for (const agents of [[], [{ id: "fixture" }], false])
    assert.throws(
      () => AgentLoop.Config({ agents }),
      "rc.1 must reject agents=" + JSON.stringify(agents),
    );
}
