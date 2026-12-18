import { test } from "node:test";
import assert from "node:assert/strict";
import { packageFixture } from "./fixture-utils.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
import { loadCatalog } from "../lib/catalog.mjs";
import rules from "../rules/severity.json" with { type: "json" };

const root = new URL("../", import.meta.url).pathname;

function inspect(source, side = "host", version = "0.3.0-rc.3") {
  const f = packageFixture(
    side === "host" ? source : "export function apply() {}",
    {
      meta: {
        type: "module",
        exports: { ".": "./index.js", "./client": "./client.js" },
        dsh: { client: { platform: "web" } },
      },
      files: {
        "client.js": side === "client" ? source : "export function apply() {}",
      },
    },
  );
  try {
    const { catalog } = loadCatalog(root, version);
    const extraction = extractWithProvenance(f.nm, { catalog });
    return buildVerdicts({
      report: extraction.report,
      rules,
      catalog,
      dshVersion: version,
    }).plugins.sample;
  } finally {
    f.cleanup();
  }
}

const argumentRisks = (plugin) =>
  plugin.findings.filter((finding) =>
    ["api-argument-invalid", "api-option-unsupported"].includes(
      finding.category,
    ),
  );

test("blocking questions reject timeoutMs and wait together, preserving dynamic uncertainty", () => {
  const bad = inspect(
    'export function apply(ctx){ctx.userQuestions.ask({timeoutMs:1000,wait:{callId:"x"}})}',
  );
  assert.equal(argumentRisks(bad).length, 1);
  assert.equal(argumentRisks(bad)[0].evidence.side, "host");
  const unknown = inspect(
    "export function apply(ctx){ctx.userQuestions.ask(makeRequest())}",
  );
  assert.equal(argumentRisks(unknown).length, 0);
  assert.match(unknown.coverage.limitations.join(" "), /参数未能静态确定/);
});

test("timed questions validate the separate duration and reject request options", () => {
  const good = inspect(
    'export function apply(ctx){ctx.userQuestions.askTimed({question:"q"},undefined,1000)}',
  );
  assert.equal(argumentRisks(good).length, 0);
  const bad = inspect(
    "export function apply(ctx){ctx.userQuestions.askTimed({timeoutMs:1000},undefined,0)}",
  );
  assert.equal(argumentRisks(bad).length, 2);
});

test("overlay callbacks check only bounded snapshot value types", () => {
  const good = inspect(
    'export function apply(ctx){ctx.appCastOverlays.register({key:"k",watch(target,changed){return changed({data:{a:"x",b:1},rect:{x:0,y:0,width:1,height:1}})}})}',
  );
  assert.equal(argumentRisks(good).length, 0);
  assert.doesNotMatch(good.coverage.limitations.join(" "), /参数未能静态确定/);
  const bad = inspect(
    'export function apply(ctx){ctx.appCastOverlays.register({key:1,watch(target,changed){return changed({data:{a:null},rect:{x:"0",y:0,width:1,height:1}})}})}',
  );
  assert.deepEqual(
    argumentRisks(bad)
      .map((finding) => finding.evidence.option)
      .sort(),
    ["data", "source"],
  );
});

test("rc.3-only interaction checks do not leak to the rc.2 baseline", () => {
  const old = inspect(
    'export function apply(ctx){ctx.userQuestions.ask({timeoutMs:1000,wait:{callId:"x"}})}',
    "host",
    "0.3.0-rc.2",
  );
  assert.equal(argumentRisks(old).length, 1);
  assert.equal(argumentRisks(old)[0].category, "api-option-unsupported");
});

test("approval countdown accepts optional valid fields and rejects malformed ones", () => {
  const good = inspect(
    'export function apply(ctx){ctx.slots.register({name:"conversation.composer"},props=>props.renderFactorySlot("conversation.approval.card",{rejectCountdown:{remainingMs:10,onClear(){}}}))}',
    "client",
  );
  assert.equal(argumentRisks(good).length, 0);
  const bad = inspect(
    'export function apply(ctx){ctx.slots.register({name:"conversation.composer"},props=>props.renderFactorySlot("conversation.approval.card",{rejectCountdown:{remainingMs:"10",onClear:1}}))}',
    "client",
  );
  assert.equal(argumentRisks(bad).length, 1);
});
