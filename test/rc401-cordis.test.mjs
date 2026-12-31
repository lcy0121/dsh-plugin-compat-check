import assert from "node:assert/strict";
import test from "node:test";
import { packageFixture, fixtureCatalog } from "./fixture-utils.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
import { childNodes, parseSource } from "../lib/syntax.mjs";
import { inspectCordis, normalizeCordisKey } from "../lib/rc401-cordis.mjs";

function findings(source) {
  const { ast, error } = parseSource(source, "sample.ts");
  assert.equal(error, null);
  const results = [];
  function visit(node) {
    const result = inspectCordis(node, (id) => id.name === "ctx");
    if (result) results.push(result);
    for (const child of childNodes(node)) visit(child);
  }
  visit(ast);
  return results;
}

test("Cordis rc.1 warns on obsolete boolean listener options only", () => {
  const [on, once] = findings(
    `ctx.on('private-event', fn, true); ctx?.['once']('x', fn, false as const)`,
  );
  assert.equal(on.method, "on");
  assert.match(on.message, /prepend: true/);
  assert.doesNotMatch(on.message, /private-event/);
  assert.equal(once.method, "once");
  assert.match(once.message, /省略/);
  assert.deepEqual(
    findings(`
    ctx.on('x', fn); ctx.once('x', fn, {prepend:true}); ctx.on('x',fn,flag);
    other.on('x',fn,true); ctx.on(...args,fn,true); ctx.on('a.b', fn, undefined);
  `),
    [],
  );
});

test("Cordis P19 key migration is advisory and restricted to service references", () => {
  assert.equal(normalizeCordisKey("remote.foo.bar"), "remote:foo:bar");
  assert.equal(normalizeCordisKey("remote:foo"), "remote:foo");
  const found = findings(`
    export const inject = ["remote.goals"] as const;
    module.exports.inject = {"connection.authentication": true};
    ctx.inject(['uiSession.sessionStatus'], use);
    ctx.get("remote.goals");ctx.set("remote.goals",value);ctx.provide("foo.bar",value);
    ctx.isolate("foo.bar");ctx.intercept("foo.bar", meta);
  `);
  assert.deepEqual(
    found.map((f) => f.method),
    [
      "inject",
      "inject",
      "inject",
      "get",
      "set",
      "provide",
      "isolate",
      "intercept",
    ],
  );
  assert.ok(found.every((f) => f.severity === "info"));
  assert.deepEqual(
    findings(`
    export const inject = ["remote:goals"];
    ctx.remote.goals(); ctx.inject({["foo:bar"]:true}, use); ctx.get("foo/bar");
    ctx.get("foo-bar"); ctx.emit("foo.bar"); other.get("foo.bar");
    ctx.inject({[unknown]: "foo.bar"}, use); ctx.get(dynamic);
  `),
    [],
  );
});

test("rc.1 and rc.2 reconcile provider aliases without promoting migration hints to failures", (t) => {
  const fixture = packageFixture(`
    export const inject = ["remote.goals"];
    export function apply(ctx) {
      ctx.provide("remote:goals", {});
      const local = ctx;
      local.once("evt",fn,true);
      { const ctx = {}; ctx.on("evt", fn, true) }
    }`);
  t.after(() => fixture.cleanup());
  function scan(dshVersion) {
    const catalog = fixtureCatalog;
    const { report } = extractWithProvenance(fixture.nm, {
      catalog,
      dshVersion,
    });
    return buildVerdicts({
      report,
      catalog,
      rules: { services: {} },
      dshVersion,
    }).plugins.sample;
  }
  const current = scan("0.4.0-rc.1");
  assert.deepEqual(
    current.findings.map((f) => [f.category, f.method]),
    [["api-migration", "once"]],
  );
  assert.ok(
    current.coverage.limitations.some((l) => l.includes("点号关联服务键")),
  );
  assert.deepEqual(
    scan("0.4.0-rc.2").findings.map((f) => [f.category, f.method]),
    [["api-migration", "once"]],
  );
  const prior = scan("0.3.0-rc.5");
  assert.deepEqual(
    prior.findings.map((f) => f.category),
    ["unprovided-dependency"],
  );
  assert.ok(
    !prior.coverage.limitations.some((l) => l.includes("点号关联服务键")),
  );
});
