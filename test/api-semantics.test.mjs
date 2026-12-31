import test from "node:test";
import { checkApiSemantics } from "../lib/api-semantics.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { packageFixture } from "./fixture-utils.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
import { loadCatalog } from "../lib/catalog.mjs";
import { validateReportBody, sealReportBody } from "../lib/contracts.mjs";
import { TOOL_VERSION } from "../lib/version.mjs";
const root = new URL("../", import.meta.url).pathname;
const rules = JSON.parse(
  fs.readFileSync(new URL("../rules/severity.json", import.meta.url)),
);
function fixture(source, side = "client") {
  return packageFixture(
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
}
function evaluate(
  source,
  { version = "0.2.1-rc.3", side = "client", customRules = rules } = {},
) {
  const f = fixture(source, side);
  try {
    const { catalog, evidence } = loadCatalog(root, version);
    const extraction = extractWithProvenance(f.nm, { catalog });
    const verdict = buildVerdicts({
      report: extraction.report,
      rules: customRules,
      catalog,
      dshVersion: version,
    });
    const report = sealReportBody({
      ...verdict,
      toolVersion: TOOL_VERSION,
      catalog: evidence,
      inputs: { hasRuntimeSurface: false },
      extraction: {
        scanComplete: extraction.report.scanComplete,
        diagnostics: extraction.report.diagnostics,
        manifests: extraction.report.manifests,
      },
    });
    assert.deepEqual(validateReportBody(report), []);
    return { p: verdict.plugins.sample, extraction };
  } finally {
    f.cleanup();
  }
}
const invalid = (p) =>
  p.findings.filter((f) => f.category === "api-argument-invalid");
const notes = (p) => p.coverage.limitations.join("\n");

test("invalid rc.3 literal draft policy is a located nonfatal static risk, including guarded calls", () => {
  for (const call of [
    "ctx.uiWorkspace.startSession",
    "ctx.uiWorkspace.startSession?.",
  ]) {
    const { p } = evaluate(
      `export function apply(ctx){${call}(undefined,{whenDraftExists:'overwrite'})}`,
    );
    assert.equal(invalid(p).length, 1);
    const finding = invalid(p)[0];
    assert.equal(finding.severity, "degraded");
    assert.equal(finding.certainty, "certain");
    assert.equal(finding.impactBasis, "inferred");
    assert.equal(finding.location.file, "client.js");
    assert.equal(finding.location.line, 1);
    assert.equal(finding.evidence.dshVersion, "0.2.1-rc.3");
    assert.equal(finding.evidence.option, "whenDraftExists");
    assert.equal(p.verdict, "partial");
    assert.equal(p.resolved.uiWorkspace.disposition, "finding");
    assert.equal(
      p.findings.some((f) => f.category === "declaration-mismatch"),
      false,
    );
  }
});

test("rc.3 valid draft policies and legacy clearPreviousDraft remain usable", () => {
  for (const options of [
    "{whenDraftExists:'keep'}",
    "{whenDraftExists:'replace'}",
    "{whenDraftExists:'append'}",
    "{clearPreviousDraft:true}",
    "{whenDraftExists:'keep',clearPreviousDraft:true}",
  ]) {
    const { p } = evaluate(
      `export function apply(ctx){ctx.uiWorkspace.startSession(undefined,${options})}`,
    );
    assert.equal(invalid(p).length, 0);
    assert.equal(
      p.findings.some((f) => f.category === "api-option-unsupported"),
      false,
    );
    assert.doesNotMatch(notes(p), /clearPreviousDraft.*弃用/);
  }
  assert.match(
    notes(
      evaluate(
        "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'keep',clearPreviousDraft:true})}",
      ).p,
    ),
    /whenDraftExists.*优先/,
  );
});

test("draft policy is version specific rather than borrowed from an adjacent or future host", () => {
  const source =
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'append'})}";
  const old = evaluate(source, { version: "0.2.1-rc.2" }).p;
  assert.equal(
    old.findings.filter((f) => f.category === "api-option-unsupported").length,
    1,
  );
  assert.equal(
    old.findings.some((f) => f.severity === "fatal"),
    false,
  );
  assert.equal(evaluate(source).p.findings.length, 0);
  for (const version of ["0.2.0-rc.2", "0.2.1-rc.4", null]) {
    // The fallback catalogue must not supply parameter/lifetime certification.
    const p = evaluate(source, { version }).p;
    assert.equal(invalid(p).length, 0);
    assert.equal(
      p.findings.some((f) => f.category === "api-option-unsupported"),
      false,
    );
    assert.match(notes(p), /语义.*未审查/);
  }
});

test("wrong known option types are reported without serializing prompt or arbitrary enum content", () => {
  const source =
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{prompt:42,clearPreviousDraft:'secret-value',whenDraftExists:'credential-like-text'})}";
  const { p, extraction } = evaluate(source);
  assert.equal(invalid(p).length, 3);
  const serialized = JSON.stringify({
    p,
    sites: extraction.report.perPlugin.sample.callSites,
  });
  assert.equal(serialized.includes("secret-value"), false);
  assert.equal(serialized.includes("credential-like-text"), false);
  const safe = evaluate(
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{prompt:'private prompt'})}",
  );
  assert.equal(
    JSON.stringify(safe.extraction.report.perPlugin.sample.callSites).includes(
      "private prompt",
    ),
    false,
  );
});

test("lexical option aliases and known mutations use the value at the call", () => {
  const { p } = evaluate(
    "export function apply(ctx){const mode='bad';const opts={whenDraftExists:mode};opts.whenDraftExists='append';ctx.uiWorkspace.startSession(undefined,opts);opts.whenDraftExists=7;ctx.uiWorkspace.startSession(undefined,opts)}",
  );
  assert.equal(invalid(p).length, 1);
  assert.equal(invalid(p)[0].evidence.option, "whenDraftExists");
});

test("dynamic, spread, getter and escaped option objects abstain rather than invent a constant", () => {
  for (const code of [
    "const opts=makeOptions();ctx.uiWorkspace.startSession(undefined,opts)",
    "ctx.uiWorkspace.startSession(undefined,{...unknown,whenDraftExists:'bad'})",
    "ctx.uiWorkspace.startSession(...args)",
    "ctx.uiWorkspace.startSession(undefined,{get whenDraftExists(){throw Error('never evaluate')}})",
    "const opts={whenDraftExists:'bad'};external(opts);ctx.uiWorkspace.startSession(undefined,opts)",
  ]) {
    const { p } = evaluate(`export function apply(ctx){${code}}`);
    assert.equal(invalid(p).length, 0, code);
    assert.match(notes(p), /参数.*未能静态确定/, code);
  }
});

test("side effects in later arguments cannot leave stale option proof", () => {
  const { p } = evaluate(
    "export function apply(ctx){const opts={whenDraftExists:'bad'};function edit(){opts.whenDraftExists='append'}ctx.uiWorkspace.startSession(undefined,opts,edit())}",
  );
  assert.equal(invalid(p).length, 0);
});

test("unexpanded closures withdraw stale option and scalar aliases", () => {
  for (const code of [
    "const opts={whenDraftExists:'bad'};function edit(){opts.whenDraftExists='append'}edit();ctx.uiWorkspace.startSession(undefined,opts)",
    "let mode='bad';function edit(){mode='append'}edit();const opts={whenDraftExists:mode};ctx.uiWorkspace.startSession(undefined,opts)",
  ]) {
    const { p } = evaluate(`export function apply(ctx){${code}}`);
    assert.equal(invalid(p).length, 0);
    assert.match(notes(p), /参数.*未能静态确定/);
  }
});

test("different helper invocations do not collapse into a certain invalid argument", () => {
  const { p } = evaluate(
    "function run(c,o){c.uiWorkspace.startSession(undefined,o)} export function apply(ctx){run(ctx,{whenDraftExists:'bad'});run(ctx,{whenDraftExists:'append'})}",
  );
  assert.equal(invalid(p).length, 0);
  assert.match(notes(p), /参数.*未能静态确定/);
});

test("same-spelled local objects and host-side client names do not inherit client semantics", () => {
  for (const [source, side] of [
    [
      "export function apply(ctx){const uiWorkspace={startSession(){}};uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}",
      "client",
    ],
    [
      "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}",
      "host",
    ],
  ]) {
    const { p } = evaluate(source, { side });
    assert.equal(invalid(p).length, 0);
    assert.doesNotMatch(notes(p), /语义提示/);
  }
});

test("official timer deprecations are notices without fabricated removal or incompatibility", () => {
  for (const version of ["0.2.1-rc.2", "0.2.1-rc.3"]) {
    const { p } = evaluate(
      "export function apply(ctx){ctx.timer.setTimeout(()=>{},1);ctx.timer.setInterval(()=>{},2)}",
      { version },
    );
    assert.equal(p.findings.length, 0);
    assert.equal(p.verdict, "ok");
    assert.match(notes(p), /弃用.*ctx.timeout/);
    assert.match(notes(p), /弃用.*ctx.interval/);
    assert.doesNotMatch(notes(p), /已移除|必然失败/);
  }
});

test("retained session lifetime is an ownership reminder rather than an invented leak finding", () => {
  const { p } = evaluate(
    "export async function apply(ctx){const ref=ctx.sessions.retain('owned',{source:'controllerOperation'});try{await ref.ready}finally{ref.release()}}",
  );
  assert.equal(p.findings.length, 0);
  assert.match(notes(p), /生命周期.*ready.*release/);
  assert.match(notes(p), /不证明.*泄漏/);
});

test("CLI text, ordinary JSON and version preview share the same semantic finding", (t) => {
  const f = fixture(
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}",
  );
  t.after(f.cleanup);
  const run = (args) =>
    spawnSync(
      process.execPath,
      ["bin/compat-check.mjs", "--nm", f.nm, ...args],
      { encoding: "utf8", timeout: 15000 },
    );
  const json = run(["--dsh-version", "0.2.1-rc.3", "--no-baseline", "--json"]);
  assert.equal(json.status, 1, json.stderr);
  assert.equal(
    JSON.parse(json.stdout).plugins.sample.findings[0].category,
    "api-argument-invalid",
  );
  const text = run(["--dsh-version", "0.2.1-rc.3", "--no-baseline"]);
  assert.match(text.stdout, /参数.*不符|参数.*无效/);
  const preview = run([
    "--dsh-version",
    "0.2.1-rc.2",
    "--upgrade-to",
    "0.2.1-rc.3",
    "--json",
  ]);
  assert.equal(preview.status, 1, preview.stderr);
  const d = JSON.parse(preview.stdout);
  assert.ok(
    d.targetReport.plugins.sample.findings.some(
      (f) => f.category === "api-argument-invalid",
    ),
  );
});

test("malformed or unregistered semantic baselines cannot authorize new rules", async () => {
  const { validateSemanticBaselines } = await import(
    "../lib/api-semantics.mjs"
  );
  assert.equal(typeof validateSemanticBaselines, "function");
  assert.deepEqual(validateSemanticBaselines(rules), []);
  for (const mutate of [
    (d) => (d.apiSemantics.schemaVersion = 99),
    (d) => (d.apiSemantics.baselines["0.2.1-rc.3"].sourceArchiveSha256 = ""),
    (d) =>
      (d.apiSemantics.baselines["0.2.1-rc.4"] = {
        ...d.apiSemantics.baselines["0.2.1-rc.3"],
        sourceTag: "dsh-v0.2.1-rc.4",
      }),
  ]) {
    const changed = structuredClone(rules);
    mutate(changed);
    assert.ok(validateSemanticBaselines(changed).length);
    const { p } = evaluate(
      "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}",
      { customRules: changed },
    );
    assert.equal(invalid(p).length, 0);
    assert.match(notes(p), /语义.*未审查/);
  }
});

test("syntax-only inferred Context cannot produce certain argument findings", () => {
  const { p } = evaluate(
    "ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})",
  );
  assert.equal(invalid(p).length, 1);
  assert.equal(invalid(p)[0].certainty, "suspected");
});

test("shipped panel renders parameter risks and maintenance notices from the canonical report", async () => {
  const { run } = await import("../bin/compat-check.mjs");
  const { toJSON } = await import("../lib/report.mjs");
  const { panelHarness } = await import("./support/panel-harness.mjs");
  const f = fixture(
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'});ctx.timer.setTimeout(()=>{},1);ctx.sessions.retain('owned',{source:'controllerOperation'})}",
  );
  let h;
  try {
    const report = toJSON(
      run({
        nm: f.nm,
        dshVersion: "0.2.1-rc.3",
        baseline: false,
        _ignoreAutoProbe: true,
      }),
    );
    h = await panelHarness({
      schemaVersion: 1,
      kind: "plugin-compat-check/report",
      ok: true,
      error: null,
      exitCode: report.exitCode,
      toolVersion: report.toolVersion,
      baseline: null,
      report,
      computedAt: "2026-10-25T00:00:00Z",
      nodeModules: f.nm,
    });
    for (const button of h
      .nodes()
      .filter(
        (n) =>
          n.type === "button" &&
          /^展开(?:查看 \d+ 条|覆盖限制)/.test(n.props["aria-label"] || ""),
      ))
      button.props.onClick();
    h.render();
    assert.match(h.text(), /API参数不符/);
    assert.match(h.text(), /弃用.*ctx.timeout/);
    assert.match(h.text(), /生命周期.*ready.*release/);
    assert.match(h.text(), /未实测业务失败/);
  } finally {
    h?.dispose();
    f.cleanup();
  }
});

// A missing rc.5 baseline must not silently skip known parameter risks.
test("rc.5 reviewed semantics use the registered exact catalogue", () => {
  const { p } = evaluate(
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'});ctx.timer.setTimeout(()=>{},1);ctx.sessions.retain('private')}",
    { version: "0.2.1-rc.5" },
  );
  assert.equal(invalid(p).length, 1);
  assert.match(notes(p), /弃用/);
  assert.match(notes(p), /生命周期/);
  assert.equal(loadCatalog(root, "0.2.1-rc.5").evidence.verified, true);
});

test("reasoning slot migration is a located coverage advisory, not a field-use error", () => {
  for (const body of [
    "ctx.slots.register({name:'conversation.chat.reasoning.body'},props=>props.text)",
    "const s=ctx.slots;const o={name:'conversation.chat.reasoning.body'};s.register(o,({rawText})=>rawText)",
    "ctx.slots.register({name:'conversation.chat.reasoning.body'},({text,running})=>running?text:text)",
  ]) {
    const { p, extraction } = evaluate(`export function apply(ctx){${body}}`, {
      version: "0.2.1-rc.5",
    });
    assert.match(notes(p), /槽位语义提示.*client.js:1/);
    assert.match(notes(p), /rawText.*Content Factory/);
    assert.match(notes(p), /props.*未验证/);
    assert.equal(p.findings.length, 0);
    assert.equal(
      extraction.report.perPlugin.sample.callSites.find(
        (s) => s.method === "register",
      ).semanticArguments.kind,
      "reasoning-body",
    );
  }
});

test("unknown slot targets abstain without copying arbitrary slot names or callback text", () => {
  for (const body of [
    "ctx.slots.register(options,()=>{})",
    "ctx.slots.register({...options,name:'conversation.chat.reasoning.body'},()=>{})",
    "const o={name:'conversation.chat.reasoning.body'};external(o);ctx.slots.register(o,()=>{})",
    "ctx.slots.register({get name(){throw Error('never execute')}},()=>{})",
  ]) {
    const { p } = evaluate(`export function apply(ctx){${body}}`, {
      version: "0.2.1-rc.5",
    });
    assert.match(notes(p), /槽位.*未能静态确定/);
    assert.equal(p.findings.length, 0);
  }
  const { p, extraction } = evaluate(
    "export function apply(ctx){ctx.slots.register({name:'private-slot-secret'},()=> 'private-body-secret')}",
    { version: "0.2.1-rc.5" },
  );
  assert.doesNotMatch(notes(p), /槽位语义提示/);
  assert.doesNotMatch(
    JSON.stringify(extraction.report.perPlugin.sample.callSites),
    /private-slot-secret|private-body-secret/,
  );
});

test("slot advisories never borrow rc.5 props semantics for old, future or host calls", () => {
  const source =
    "export function apply(ctx){ctx.slots.register({name:'conversation.chat.reasoning.body'},p=>p.text)}";
  for (const version of [
    "0.2.1-rc.2",
    "0.2.1-rc.3",
    "0.2.1-rc.4",
    "0.2.1-rc.6",
    null,
  ]) {
    const { p } = evaluate(source, { version });
    assert.doesNotMatch(notes(p), /槽位语义提示/);
    assert.match(notes(p), /槽位.*未审查/);
  }
  const { p } = evaluate(source, { version: "0.2.1-rc.5", side: "host" });
  assert.doesNotMatch(notes(p), /槽位语义提示/);
});

test("rc.5 slot coverage advice translates in the shipped presentation while preserving raw identity", async () => {
  const { evidenceNote } = await import("../plugin/src/i18n/presentation.mjs");
  const { localeStore } = await import("../plugin/src/i18n/runtime.mjs");
  const { p } = evaluate(
    "export function apply(ctx){ctx.slots.register({name:'conversation.chat.reasoning.body'},p=>p.text)}",
    { version: "0.2.1-rc.5" },
  );
  const original = notes(p)
    .split("\n")
    .find((n) => n.startsWith("槽位语义提示"));
  try {
    for (const lang of ["en", "ko"]) {
      localeStore.setPreference(lang);
      const text = evidenceNote(original);
      assert.doesNotMatch(text, /[\p{Script=Han}]/u);
      assert.match(text, /client.js:1/);
      assert.match(text, /rawText/);
      assert.equal(
        evidenceNote("用户原始说明 " + original),
        "用户原始说明 " + original,
      );
    }
  } finally {
    localeStore.setPreference("auto");
  }
  assert.equal(
    notes(p)
      .split("\n")
      .find((n) => n.startsWith("槽位语义提示")),
    original,
  );
});

test("slot proof is withdrawn by mutations, call argument effects and ambiguous helpers", () => {
  for (const body of [
    "const o={name:'conversation.chat.reasoning.body'};ctx.slots.register(o,mutate(o))",
    "const o={name:'conversation.chat.reasoning.body'};o.name=dynamic;ctx.slots.register(o,()=>{})",
    "function bind(o){ctx.slots.register(o,()=>{})}bind({name:'conversation.chat.reasoning.body'});bind({name:'other'})",
  ]) {
    const { p } = evaluate(`export function apply(ctx){${body}}`, {
      version: "0.2.1-rc.5",
    });
    assert.match(notes(p), /槽位.*未能静态确定/);
    assert.doesNotMatch(notes(p), /槽位语义提示/);
  }
  const { p } = evaluate(
    "export function apply(ctx){const slots={register(){}};slots.register({name:'conversation.chat.reasoning.body'},()=>{})}",
    { version: "0.2.1-rc.5" },
  );
  assert.doesNotMatch(notes(p), /槽位语义提示/);
});

test("malformed rc.5 props provenance abstains for all semantic decisions", async () => {
  const { validateSemanticBaselines } = await import(
    "../lib/api-semantics.mjs"
  );
  for (const change of [
    (b) => delete b.reasoningBody,
    (b) => (b.reasoningBody.rawField = "text"),
    (b) => (b.reasoningBody.displaySource = "missing.ts"),
  ]) {
    const copy = structuredClone(rules);
    change(copy.apiSemantics.baselines["0.2.1-rc.5"]);
    assert.ok(validateSemanticBaselines(copy).length);
    const { p } = evaluate(
      "export function apply(ctx){ctx.slots.register({name:'conversation.chat.reasoning.body'},()=>{});ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}",
      { version: "0.2.1-rc.5", customRules: copy },
    );
    assert.equal(invalid(p).length, 0);
    assert.match(notes(p), /槽位语义未审查/);
    assert.doesNotMatch(notes(p), /槽位语义提示/);
  }
});

// Removing the exact rc.1 baseline or migration routing must fail these checks.
test("rc.1 independently certifies draft types and retains timer/ownership/reasoning notices", () => {
  const { p } = evaluate(
    "export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad',prompt:4});ctx.timer.setTimeout(()=>{},1);ctx.sessions.retain('id',{source:'controllerOperation'});ctx.slots.register({name:'conversation.chat.reasoning.body'},p=>p.text)}",
    { version: "0.2.2-rc.1" },
  );
  assert.equal(invalid(p).length, 2);
  assert.ok(
    invalid(p).every(
      (f) =>
        f.evidence.sourceArchiveSha256 ===
          "416750920b64272899259c26b2fa0a4341132c9c19b43337da502ab7ebd599f1" &&
        f.severity === "degraded",
    ),
  );
  assert.match(notes(p), /定时器.*disposer/);
  assert.match(notes(p), /ready.*release/);
  assert.match(notes(p), /rawText.*Content Factory/);
  assert.match(notes(p), /附件.*保留/);
});

test("rc.1 host projection and Agent/Session entry calls receive located migration coverage", () => {
  const { p } = evaluate(
    "export async function apply(ctx){ctx.sessionProjections.register(def);ctx.sessionProjections.snapshot(session);ctx.sessionProjections.cachedSnapshot(session);ctx.sessionProjections.onEventChanged(listener);ctx.agents.get('id');ctx.sessionController.control(signal);ctx.sessionController.events(request,signal);ctx.sessionController.state(request,signal)}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.equal(p.findings.length, 0);
  for (const pattern of [
    /register.*index.js:1.*await/,
    /snapshot.*asOfSeq/,
    /cachedSnapshot.*不完整/,
    /onEventChanged.*changes.*val/,
    /agent.model.select.*agent\/request/,
    /control.*changes/,
    /events.*seq/,
    /state.*运行状态/,
  ])
    assert.match(notes(p), pattern);
  assert.match(notes(p), /未验证.*await/);
  assert.match(notes(p), /回调.*未验证/);
});

test("rc.1 projection validation reports only proven stateVersion failures without definition contents", () => {
  for (const value of ["-1", "1.5", "'private-version'"]) {
    const { p, extraction } = evaluate(
      `export function apply(ctx){ctx.sessionProjections.register({key:'private-key',stateVersion:${value},apply(s){return s}})}`,
      { version: "0.2.2-rc.1", side: "host" },
    );
    assert.equal(invalid(p).length, 1);
    assert.equal(invalid(p)[0].evidence.option, "stateVersion");
    assert.doesNotMatch(
      JSON.stringify(extraction.report.perPlugin.sample.callSites),
      /private-key|private-version/,
    );
  }
  for (const code of [
    "ctx.sessionProjections.register({stateVersion:0})",
    "ctx.sessionProjections.register({...x,stateVersion:-1})",
    "const d={stateVersion:-1};external(d);ctx.sessionProjections.register(d)",
    "ctx.sessionProjections.register({get stateVersion(){throw Error()}})",
  ]) {
    const { p } = evaluate(`export function apply(ctx){${code}}`, {
      version: "0.2.2-rc.1",
      side: "host",
    });
    assert.equal(invalid(p).length, 0, code);
  }
});

test("new migration contracts are exact version and side bound, leaving local objects alone", () => {
  const source =
    "export function apply(ctx){ctx.sessionProjections.cachedSnapshot(session);ctx.agents.get('id')}";
  for (const version of ["0.2.1-rc.5", "0.2.2-rc.4", null]) {
    const { p } = evaluate(source, { version, side: "host" });
    assert.doesNotMatch(notes(p), /agent.model.select|不完整.*baseline/);
    assert.match(notes(p), /语义未审查/);
  }
  const { p } = evaluate(
    "export function apply(ctx){const sessionProjections={register(){}};sessionProjections.register({stateVersion:-1})}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.equal(invalid(p).length, 0);
  assert.doesNotMatch(notes(p), /迁移提示/);
});

test("proven host agent/request registrations get migration advice without inspecting callback mutation", () => {
  for (const body of [
    "ctx.on('agent/request',async(p,next)=>({...await next(),provider:'secret-route'}))",
    "const event='agent/request';ctx.on(event,handler)",
  ]) {
    const { p, extraction } = evaluate(`export function apply(ctx){${body}}`, {
      version: "0.2.2-rc.1",
      side: "host",
    });
    assert.match(notes(p), /agent\/request.*agent.model.select/);
    assert.match(notes(p), /回调.*未验证/);
    assert.equal(p.findings.length, 0);
    assert.doesNotMatch(
      JSON.stringify(extraction.report.perPlugin.sample.semanticSites),
      /secret-route/,
    );
  }
  for (const body of [
    "const ctx={on(){}};ctx.on('agent/request',handler)",
    "ctx.on(dynamicEvent,handler)",
    "ctx.on('other-event',handler)",
  ]) {
    const { p } = evaluate(`export function apply(root){${body}}`, {
      version: "0.2.2-rc.1",
      side: "host",
    });
    assert.doesNotMatch(notes(p), /agent.model.select/);
  }
  const { p } = evaluate(
    "export function apply(ctx){ctx.on('agent/request',handler)}",
    { version: "0.2.1-rc.5", side: "host" },
  );
  assert.doesNotMatch(notes(p), /agent.model.select/);
  assert.match(notes(p), /语义未审查/);
});

test("rc.1 tool admission is step conditional coverage rather than a fabricated available-tool guarantee", () => {
  const { p } = evaluate(
    "export function apply(ctx){ctx.tools.resolve(options);ctx.tools.executable(step,call);ctx.tools.execute(options)}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.equal(p.findings.length, 0);
  assert.match(notes(p), /tools.resolve.*step/);
  assert.match(notes(p), /tools.executable.*condition/);
  assert.match(notes(p), /tools.execute.*批/);
});

test("semantic hook sites consume the shared callpoint budget", async () => {
  const { assertAnalysisBudget } = await import("../lib/analysis-budget.mjs");
  assert.throws(
    () =>
      assertAnalysisBudget(
        { perPlugin: { p: { callSites: [{}], semanticSites: [{}] } } },
        { callSites: 1 },
      ),
    /budget/,
  );
});

test("worker CLI and upgrade preview preserve fixed hook migration coverage", (t) => {
  const f = fixture(
    "export function apply(ctx){ctx.on('agent/request',handler)}",
    "host",
  );
  t.after(f.cleanup);
  for (const args of [
    ["--dsh-version", "0.2.2-rc.1", "--no-baseline"],
    ["--dsh-version", "0.2.1-rc.5", "--upgrade-to", "0.2.2-rc.1"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["bin/compat-check.mjs", "--nm", f.nm, ...args, "--json"],
      { encoding: "utf8", timeout: 15000 },
    );
    assert.notEqual(result.status, 3, result.stderr);
    const value = JSON.parse(result.stdout),
      report = value.targetReport || value;
    assert.match(
      report.plugins.sample.coverage.limitations.join("\n"),
      /agent\/request.*agent.model.select/,
    );
    assert.equal(report.plugins.sample.findings.length, 0);
    assert.equal(report.plugins.sample.coverage.verifiedCalls, 0);
  }
});

test("rc.1 migration advice translates built-in prose but preserves evidence identity", async () => {
  const { evidenceNote } = await import("../plugin/src/i18n/presentation.mjs");
  const { localeStore } = await import("../plugin/src/i18n/runtime.mjs");
  const { p } = evaluate(
    "export function apply(ctx){ctx.on('agent/request',handler);ctx.sessionProjections.register({stateVersion:0});ctx.sessionProjections.cachedSnapshot(s);ctx.tools.resolve(o)}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  const raw = p.coverage.limitations.filter((n) => n.startsWith("迁移提示："));
  try {
    for (const lang of ["en", "ko"]) {
      localeStore.setPreference(lang);
      for (const note of raw) {
        assert.doesNotMatch(evidenceNote(note), /[\p{Script=Han}]/u);
        assert.match(evidenceNote(note), /index.js:1/);
        assert.equal(evidenceNote("用户说明 " + note), "用户说明 " + note);
      }
    }
  } finally {
    localeStore.setPreference("auto");
  }
});

test("Session follow opening snapshots and migration-deferred projection hints remain distinct", () => {
  const { p } = evaluate(
    "export function apply(ctx){ctx.sessionController.follow(request,signal);ctx.sessionController.projections(request,signal)}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.match(notes(p), /follow.*快照/);
  assert.match(notes(p), /projections.*迁移.*缓存提示/);
});

test("author CI worker retains hook advice without promoting it to a finding", (t) => {
  const f = fixture(
    "throw Error('must not execute');export function apply(ctx){ctx.on('agent/request',handler)}",
    "host",
  );
  t.after(f.cleanup);
  const result = spawnSync(
    process.execPath,
    [
      "tools/author-ci.mjs",
      "--package",
      f.nm + "/sample",
      "--versions",
      "0.2.2-rc.1",
    ],
    { encoding: "utf8", timeout: 20000 },
  );
  assert.notEqual(result.status, 3, result.stderr + result.stdout);
  const value = JSON.parse(result.stdout),
    p = value.cells[0].report.plugins.sample;
  assert.match(notes(p), /agent\/request.*agent.model.select/);
  assert.equal(p.findings.length, 0);
});

test("malformed rc.1 migration provenance abstains across host and client semantics", async () => {
  const { validateSemanticBaselines } = await import(
    "../lib/api-semantics.mjs"
  );
  for (const change of [
    (b) => delete b.migrationNotices["host:tools.resolve"],
    (b) =>
      (b.migrationNotices["host:sessionProjections.register"].source =
        "missing.ts"),
  ]) {
    const copy = structuredClone(rules);
    change(copy.apiSemantics.baselines["0.2.2-rc.1"]);
    assert.ok(validateSemanticBaselines(copy).length);
    const { p } = evaluate(
      "export function apply(ctx){ctx.sessionProjections.register({stateVersion:-1});ctx.on('agent/request',handler)}",
      { version: "0.2.2-rc.1", side: "host", customRules: copy },
    );
    assert.equal(invalid(p).length, 0);
    assert.match(notes(p), /语义未审查/);
    assert.doesNotMatch(notes(p), /迁移提示/);
  }
});

test("agent/request hook proof is withdrawn after Context mutation, escape or inference", () => {
  for (const body of [
    "ctx.on=foreign;ctx.on('agent/request',handler)",
    "external(ctx);ctx.on('agent/request',handler)",
    "ctx[dynamic]=foreign;ctx.on('agent/request',handler)",
    "ctx.on=()=>{};ctx.on('agent/request',handler)",
    "ctx.on('agent/request',mutate(ctx))",
  ]) {
    const { p, extraction } = evaluate(`export function apply(ctx){${body}}`, {
      version: "0.2.2-rc.1",
      side: "host",
    });
    assert.doesNotMatch(notes(p), /迁移提示：agent\/request/, body);
    assert.equal(
      extraction.report.perPlugin.sample.semanticSites?.length || 0,
      0,
      body,
    );
  }
  const { p, extraction } = evaluate(
    "function helper(ctx){ctx.on('agent/request',handler)}export function apply(root){}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.doesNotMatch(notes(p), /迁移提示：agent\/request/);
  assert.equal(
    extraction.report.perPlugin.sample.semanticSites?.length || 0,
    0,
  );
});

test("untouched proven Context aliases retain fixed hook migration coverage", () => {
  const { p } = evaluate(
    "function helper(owner){const alias=owner;alias.on('agent/request',handler)}export function apply(ctx){helper(ctx)}",
    { version: "0.2.2-rc.1", side: "host" },
  );
  assert.match(notes(p), /迁移提示：agent\/request.*agent.model.select/);
});

test("new semantic abstention templates translate without changing raw evidence or identities", async () => {
  const { evidenceNote } = await import("../plugin/src/i18n/presentation.mjs");
  const { localeStore } = await import("../plugin/src/i18n/runtime.mjs");
  const examples = [
    "语义未审查（事件契约）：agent/request @ index.js:7 [DSH 0.2.2-rc.2]；不借用邻近版本的回调契约",
    "语义未审查（迁移/生命周期）：sessionProjections.snapshot @ host.js:8 [DSH 0.2.2-rc.2]；不借用邻近版本的运行行为",
    "参数未能静态确定：sessionProjections.register @ host.js:9 [DSH 0.2.2-rc.1] 的 stateVersion；动态、展开、访问器或逃逸值不证明参数正确",
  ];
  const snapshot = JSON.stringify(examples);
  try {
    for (const lang of ["en", "ko"]) {
      localeStore.setPreference(lang);
      for (const value of examples) {
        const output = evidenceNote(value);
        assert.doesNotMatch(output, /[\p{Script=Han}]/u);
        const context = value
          .slice(value.indexOf("：") + 1, value.indexOf("；"))
          .replace(/ 的 stateVersion$/, "");
        assert.ok(output.includes(context));
        assert.equal(evidenceNote("用户说明 " + value), "用户说明 " + value);
      }
    }
  } finally {
    localeStore.setPreference("auto");
  }
  assert.equal(JSON.stringify(examples), snapshot);
});

const modernHost = `export function apply(ctx){
ctx.agents.create(options);ctx.agents.withInitiator(agent,handler);
ctx.tools.selectExecutor(agent);ctx.tools.execute(batch);
ctx.sessions.get(id);ctx.sessionPersistence.open(id);
ctx.subagents.startActivation(spec);ctx.agentTeams.listTasks(agent);
ctx.pluginManager.listBundles();ctx.mcpManager.probe(name);
ctx.on('agent/request',handler);
}`;

test("rc.2 and rc.3 independently certify located migration entries without certifying execution", () => {
  for (const version of ["0.2.2-rc.2", "0.2.2-rc.3"]) {
    const { p } = evaluate(modernHost, { version, side: "host" });
    assert.equal(
      p.findings.filter((f) =>
        ["api-argument-invalid", "api-option-unsupported"].includes(f.category),
      ).length,
      0,
    );
    assert.equal(p.coverage.verifiedCalls, 0);
    for (const text of [
      "ownerCtx",
      "withInitiator",
      "isConcurrencySafe",
      "AttachmentError",
      "append(eventTuples)",
      "ownerName ?? ownerId",
      "interrupt_agent",
      "BundleInfo.update",
      "MCP register",
      "agent.model.select",
    ])
      assert(notes(p).includes(text), version + ": " + text);
    assert.match(notes(p), /返回对象.*未|未追踪返回对象/);
    assert.match(notes(p), /未执行连接、鉴权/);
  }
});

test("modern semantics preserve nonfatal scalar checks and abstain on returned objects", () => {
  for (const version of ["0.2.2-rc.2", "0.2.2-rc.3"]) {
    const host = evaluate(
      `export function apply(ctx){const s=ctx.sessions.get(id);s.append('event',payload);ctx.sessionProjections.register({stateVersion:-1})}`,
      { version, side: "host" },
    );
    assert.equal(invalid(host.p).length, 1);
    assert.equal(invalid(host.p)[0].severity, "degraded");
    assert.equal(
      host.p.findings.some((f) => f.method === "append"),
      false,
    );
    const client = evaluate(
      `export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'invalid'});ctx.slots.register({name:'conversation.chat.reasoning.body',render(){}})}`,
      { version },
    );
    assert.equal(invalid(client.p).length, 1);
    assert.match(notes(client.p), /rawText/);
  }
});

test("modern entry guidance keeps Context proof, side and exact-version boundaries", () => {
  for (const version of ["0.2.2-rc.2", "0.2.2-rc.3"]) {
    for (const source of [
      `export function apply(ctx){const local={mcpManager:{probe(){}}};local.mcpManager.probe(name)}`,
      `export function apply(ctx){external(ctx);ctx.mcpManager.probe(name)}`,
      `export function apply(ctx){ctx.mcpManager=other;ctx.mcpManager.probe(name)}`,
    ]) {
      const { p } = evaluate(source, { version, side: "host" });
      assert.doesNotMatch(notes(p), /MCP register/);
    }
    const { p } = evaluate(
      `export function apply(ctx){ctx.agents.withInitiator(a,f);ctx.mcpManager.probe(name)}`,
      { version, side: "client" },
    );
    assert.doesNotMatch(notes(p), /ownerCtx|MCP register/);
  }
  for (const version of ["0.2.2-rc.1", "0.2.2-rc.4", null]) {
    const { p } = evaluate(
      `export function apply(ctx){ctx.mcpManager.probe(name);ctx.sessions.get(id)}`,
      { version, side: "host" },
    );
    assert.doesNotMatch(notes(p), /MCP register|append\(eventTuples\)/);
  }
});

test("modern receipt provenance is independent and missing entry proof disables certification", async () => {
  const { validateSemanticBaselines } = await import(
    "../lib/api-semantics.mjs"
  );
  assert.deepEqual(validateSemanticBaselines(rules), []);
  const digests = new Set();
  for (const version of ["0.2.2-rc.2", "0.2.2-rc.3"]) {
    const receipt = JSON.parse(
      fs.readFileSync(
        new URL(
          `../rules/dsh-${version}-semantics-review.json`,
          import.meta.url,
        ),
      ),
    );
    const baseline = rules.apiSemantics.baselines[version];
    assert.equal(receipt.sourceArchiveSha256, baseline.sourceArchiveSha256);
    assert.equal(receipt.sourceTag, "dsh-v" + version);
    assert.deepEqual(receipt.sources, baseline.sources);
    assert.deepEqual(receipt.reviewedContracts, baseline.migrationNotices);
    assert(Object.keys(receipt.sources).length <= 24);
    digests.add(receipt.sourceArchiveSha256);
    const copy = structuredClone(rules);
    delete copy.apiSemantics.baselines[version].migrationNotices[
      "host:mcpManager.probe"
    ];
    assert(validateSemanticBaselines(copy).length);
    const { p } = evaluate(modernHost, {
      version,
      side: "host",
      customRules: copy,
    });
    assert.doesNotMatch(notes(p), /MCP register|ownerCtx/);
    assert.match(notes(p), /语义未审查/);
  }
  assert.equal(digests.size, 2);
});

test("modern migration advice translates all fixed paragraphs and preserves evidence identity", async () => {
  const { evidenceNote } = await import("../plugin/src/i18n/presentation.mjs");
  const { localeStore } = await import("../plugin/src/i18n/runtime.mjs");
  try {
    for (const version of ["0.2.2-rc.2", "0.2.2-rc.3"]) {
      const { p } = evaluate(modernHost, { version, side: "host" });
      const raw = p.coverage.limitations.filter((n) =>
        n.startsWith("迁移提示："),
      );
      for (const lang of ["en", "ko"]) {
        localeStore.setPreference(lang);
        for (const note of raw) {
          const rendered = evidenceNote(note);
          assert.doesNotMatch(rendered, /[\p{Script=Han}]/u);
          assert(rendered.includes("DSH " + version));
          assert.match(rendered, /index.js:\d+/);
          assert.equal(evidenceNote("user " + note), "user " + note);
        }
      }
    }
  } finally {
    localeStore.setPreference("auto");
  }
});

test("rc.5 reports located search and refusal guidance only for proved DSH receivers", () => {
  const source = `export function apply(ctx) {
    ctx.web.search({ query: 'fixture', llmProvider: 'fixture-route' });
    ctx.web.searchReady('fixture-route');
    ctx.web.fetch({ url: 'https://fixture.invalid' });
    ctx.llm.stream({});
    ctx.sessionController.events('fixture');
    unrelated.web.search({ query: 'unknown' });
  }`;
  const rc5 = evaluate(source, { version: "0.2.2-rc.5", side: "host" }).p;
  assert.match(notes(rc5), /web\.search @ .*WebSearchRequest\.llmProvider/);
  assert.match(notes(rc5), /web\.searchReady @ .*只询问选中提供方/);
  assert.match(notes(rc5), /web\.fetch @ .*默认 HTTP/);
  assert.match(notes(rc5), /llm\.stream @ .*CONTENT_REFUSED/);
  assert.match(notes(rc5), /sessionController\.events @ .*CONTENT_REFUSED/);
  assert.equal(rc5.coverage.verifiedCalls, 0);
  assert.deepEqual(rc5.findings, []);
  assert.equal(notes(rc5).match(/web\.search @ /g)?.length, 1);
  for (const version of ["0.2.2-rc.3", "0.2.2-rc.4", "9.9.9"]) {
    const other = evaluate(source, { version, side: "host" }).p;
    assert.doesNotMatch(notes(other), /CONTENT_REFUSED|Messages/);
  }
});

test("0.3 distinguishes private, removed and deprecated APIs at located calls", () => {
  const source = `export function apply(ctx) {
    ctx.agentLoop.createAgent({}); ctx.agentLoop.createFromData(d); ctx.agentLoop.resume({});
    ctx.sessions.create("x"); ctx.sessions.fork("x");
    ctx.sessionProjections.snapshot(s); ctx.sessionProjections.hydrate(s);
    ctx.deepseekAccount.resolveToken(); ctx.deepseekAccount.rejectToken();
    ctx.tools.selectExecutor(a); ctx.tools.resolve(a); ctx.connection.requestRejection(req);
  }`;
  const v = "0.3.0-rc.2";
  const r = evaluate(source, { version: v, side: "host" }).p;
  for (const pattern of [
    /agentLoop.createAgent @ index.js:2 .*私有.*ctx.agents.create/,
    /agentLoop.createFromData .*ctx.agents.createFromData/,
    /agentLoop.resume .*ctx.agents.resume/,
    /sessions.create .*sessionData.create/,
    /sessions.fork .*parentData.fork/,
    /sessionProjections.snapshot .*弃用.*getProjections/,
    /sessionProjections.hydrate .*已移除/,
    /deepseekAccount.resolveToken .*deepseekAuth.authorize/,
    /deepseekAccount.rejectToken .*私有/,
    /tools.selectExecutor .*setRoot/,
    /tools.resolve .*ToolStep.capture/,
    /connection.requestRejection .*peer/,
  ])
    assert.match(notes(r), pattern);
  assert(!r.findings.some((x) => x.method === "snapshot"));
  for (const version of ["0.2.2-rc.5", "0.3.0-rc.1", "0.3.0", "9.9.9"])
    assert.doesNotMatch(
      notes(evaluate(source, { version, side: "host" }).p),
      /ToolStep.capture|parentData.fork|deepseekAuth.authorize|私有方法/,
    );
});
test("registry registration requires a known legacy option and the client slot needs a fixed name", () => {
  const version = "0.3.0-rc.2";
  const tools = (expr) =>
    notes(
      evaluate(`export function apply(ctx){ctx.tools.register(tool,${expr})}`, {
        version,
        side: "host",
      }).p,
    );
  assert.match(tools("{when: check}"), /AgentToolRegistry/);
  for (const expr of [
    "undefined",
    "{}",
    "{other:true}",
    "dynamic",
    "{...other}",
  ])
    assert.doesNotMatch(tools(expr), /AgentToolRegistry/);
  assert.match(tools("dynamic"), /注册条件未知/);
  const call = (arg) =>
    `export function apply(ctx){ctx.slots.register({name:${arg}}, view)}`;
  const old = call("'settings.plugins.tab'");
  assert.match(
    notes(evaluate(old, { version }).p),
    /settings.plugins.tab.*plugins.tab/,
  );
  assert.doesNotMatch(
    notes(evaluate(old, { version: "0.2.2-rc.5" }).p),
    /新版侧栏/,
  );
  assert.doesNotMatch(
    notes(evaluate(old, { version, side: "host" }).p),
    /新版侧栏/,
  );
  assert.doesNotMatch(
    notes(evaluate(call("'plugins.tab'"), { version }).p),
    /新版侧栏/,
  );
  assert.match(notes(evaluate(call("dynamic"), { version }).p), /槽位覆盖限制/);
  assert.doesNotMatch(
    notes(evaluate(call("dynamic"), { version }).p),
    /新版侧栏/,
  );
});
test("the exact agent-loop patch is rejected by rc.1 and ignored by rc.2, with no config values retained", () => {
  const patch =
    "- insert:\n    - id: agent-loop\n      name: '@deepseek-ai/dsh-agent-loop'\n      config:\n        agents: [{id: never-export-me}]\n";
  const inspect = (value, version) => {
    const f = packageFixture("", { files: { "cordis.patch.yml": value } });
    try {
      const { catalog } = loadCatalog(root, version);
      const { report } = extractWithProvenance(f.nm, {
        catalog,
        dshVersion: version,
      });
      assert(!JSON.stringify(report).includes("never-export-me"));
      return notes(
        buildVerdicts({ report, rules, catalog, dshVersion: version }).plugins
          .sample,
      );
    } finally {
      f.cleanup();
    }
  };
  const v = "0.3.0-rc.2";
  assert.match(inspect(patch, "0.3.0-rc.1"), /配置拒绝.*cordis.patch.yml:5/);
  assert.match(
    inspect(patch, v),
    /配置已弃用.*cordis.patch.yml:5.*忽略.*不再据此创建/,
  );
  for (const version of [v, "0.3.0-rc.1"]) {
    const group =
      "- insert:\n    - id: parent\n      name: 'cordis:group'\n      group: true\n      config:\n        - {id: child, name: original}\n";
    const children =
      "        - id: child\n          name: '@deepseek-ai/dsh-agent-loop'\n          config: {agents: []}\n";
    const replacement = group + "- id: parent\n  config:\n" + children;
    assert.match(inspect(replacement, version), /配置已弃用|配置拒绝/);
    assert.doesNotMatch(
      inspect(replacement + "- id: child\n  disabled: true\n", version),
      /配置已弃用|配置拒绝/,
    );
    for (const name of ["cordis:group", "@deepseek-ai/cordis-plugin-group"]) {
      assert.match(
        inspect(
          "- insert:\n    - name: '" + name + "'\n      config:\n" + children,
          version,
        ),
        /配置已弃用|配置拒绝/,
      );
    }
  }
  assert.match(inspect(patch, "0.3.0"), /配置语义未审查/);
  assert.doesNotMatch(inspect(patch, "0.2.2-rc.5"), /配置拒绝|配置已弃用/);
  for (const other of [
    patch.replace("dsh-agent-loop", "other"),
    patch.replace("config:", "disabled: true\n      config:"),
    patch + "- id: agent-loop\n  config: {}\n",
    patch.replace("agents:", "ids:"),
  ])
    assert.doesNotMatch(inspect(other, v), /配置已弃用/);
  for (const value of ["null", "~", ""]) {
    const empty = patch.replace("[{id: never-export-me}]", value);
    for (const version of [v, "0.3.0-rc.1"])
      assert.doesNotMatch(inspect(empty, version), /配置已弃用|配置拒绝/);
  }
  assert.match(
    inspect("- id: agent-loop\n  config: { agents: [] }\n", v),
    /配置覆盖限制/,
  );
});

test("inherited property names are not migration services", () => {
  const callSites = ["constructor", "toString", "__proto__"].map((service) => ({
    service,
    method: "read",
    sides: ["host", "client"],
    file: "index.js",
    line: 1,
  }));
  for (const version of ["0.4.0-rc.2", "0.4.0-rc.3"]) {
    assert.deepEqual(checkApiSemantics({ callSites }, rules, version), {
      findings: [],
      limitations: [],
    });
  }
});
