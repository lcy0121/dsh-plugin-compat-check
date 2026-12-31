import assert from "node:assert/strict";
import { test } from "node:test";
import { packageFixture, fixtureCatalog } from "./fixture-utils.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
const next = "0.4.0-rc.1";
function findings(source, version = next, patch) {
  const fixture = packageFixture(source, {
    files: patch ? { "cordis.patch.yml": patch } : {},
  });
  try {
    const { report } = extractWithProvenance(fixture.nm, {
      catalog: fixtureCatalog,
      dshVersion: version,
    });
    const p = buildVerdicts({
      report,
      catalog: fixtureCatalog,
      rules: { services: {} },
      dshVersion: version,
    }).plugins.sample;
    return p.findings.filter((f) => f.ruleRef?.startsWith("rc401."));
  } finally {
    fixture.cleanup();
  }
}
test("rc.1 Agent removal notices are bound to official exports and a proven Context", () => {
  const source = `
 import {agentCarrier as carrier} from "@deepseek-ai/dsh-agent";
 export {parentAgentOptionsForDelegation as old} from "@deepseek-ai/dsh-subagent";
 import "@deepseek-ai/dsh-agent-tool-presentation";
 export function apply(ctx) {
   ctx.agentLoop.create("test");
   ctx.on("agent/request-error",()=>{});
   ctx.agents.setFactory({createAgent(){}});
   ctx.agents.create({seed:[{text:"do not log"}]});
   ctx.agents.createFromData(data,{mode:"restore"});
   ctx.subagents.startActivation({outputSchema:{}});
   ctx.workflowEngine.start();
 }`;
  const rows = findings(source);
  assert.deepEqual(
    findings(source, "0.4.0-rc.2").map((f) => f.method),
    rows.map((f) => f.method),
  );
  assert.deepEqual(
    rows.map((f) => f.method).sort(),
    [
      "agentCarrier",
      "parentAgentOptionsForDelegation",
      "agent-tool-presentation",
      "create",
      "agent/request-error",
      "setFactory",
      "create",
      "createFromData",
      "startActivation",
      "start",
    ].sort(),
  );
  assert(!JSON.stringify(rows).includes("do not log"));
  assert.deepEqual(findings(source, "0.3.0-rc.5"), []);
});
test("rc.1 valid factory, empty history, dynamic options and unrelated APIs stay clean", () => {
  assert.deepEqual(
    findings(`
 import {agentCarrier} from "./other.js";
 import {agentEvents as parentAgentOptionsForDelegation} from "@deepseek-ai/dsh-agent";
 export function apply(ctx){
   ctx.agents.setFactory({start(ownerCtx,req){}});
   ctx.agents.create({seed:[],inheritedEventCount:0,meta:{isSeeded:false}});
   ctx.agents.create({seed:[1],...options});
   ctx.agents.createFromData(data,{mode:"create"});
   ctx.agents.resume({resumeSessionId:id});
   ctx.on("agent/request-finish",()=>{});
   other.agentLoop.create();
   other.on("agent/request-error",()=>{});
 }`),
    [],
  );
});
test("rc.1 active bundle and preset rows flag retired tools, not disabled entries", () => {
  const patch = `- insert:
    - name: ./index.js
    - name: '@deepseek-ai/dsh-tool-workflow'
    - name: '@deepseek-ai/dsh-tool-ralph'
      disabled: true
    - name: '@deepseek-ai/dsh-agent-preset'
      config:
        plugins:
          - name: '@deepseek-ai/dsh-agent-tool-presentation'
          - name: '@deepseek-ai/dsh-tool-registry-native'
`;
  for (const target of [next, "0.4.0-rc.2"]) {
    const rows = findings("export function apply(){}", target, patch);
    assert.deepEqual(rows.map((f) => f.location.line).sort(), [3, 9]);
  }
  assert.deepEqual(
    findings("export function apply(){}", "0.3.0-rc.5", patch),
    [],
  );
});
test("rc.1 merged PTC settings flag only rejected non-default modes", () => {
  const patch = `- insert:
    - name: ./index.js
    - id: ptc
      name: '@deepseek-ai/dsh-ptc-runtime-node'
      config: {executionMode: per-call}
    - name: '@deepseek-ai/dsh-cua'
      config: {standaloneRunCode: {runtime: {replScoped: true}}}
- id: ptc
  config: {executionMode: persistent-in-memory, scriptPersistence: false}
`;
  assert.deepEqual(findings("export function apply(){}", next, patch), []);
  const rows = findings(
    "export function apply(){}",
    next,
    patch.replace("scriptPersistence: false", "scriptPersistence: true"),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].method, "scriptPersistence");
  assert.equal(rows[0].location.line, 9);
});
