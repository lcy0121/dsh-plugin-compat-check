import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run } from "../bin/compat-check.mjs";
import { render, toJSON } from "../lib/report.mjs";
import { assertReportBody, CATALOG_REFERENCES } from "../lib/contracts.mjs";
import { loadCatalog } from "../lib/catalog.mjs";
import { SUPPORTED_PREVIEW_VERSIONS } from "../lib/upgrade-contract.mjs";
import { renderIssueReport } from "../lib/issue-report.mjs";
import { panelHarness } from "./support/panel-harness.mjs";
const root = path.resolve("."),
  nm = path.join(root, "test/fixtures/labels"),
  latestDigest =
    "2777289dd6137d5c40854c2fd4f0d2cb72e29fccfafb4403d2b198e3ad25946f";
const result = (dshVersion, catalog) =>
  run({ nm, dshVersion, catalog, baseline: false, _ignoreAutoProbe: true });

test("ordinary reports distinguish an exact reviewed catalogue from unknown and future version fallback", () => {
  for (const [version, reference, selection, verified] of [
    ["0.2.0-rc.2", "0.2.0-rc.2", "exact", true],
    ["0.2.1-rc.2", "0.2.1-rc.2", "exact", true],
    ["0.2.1-rc.3", "0.2.1-rc.3", "exact", true],
    ["0.2.1-rc.5", "0.2.1-rc.5", "exact", true],
    ["0.2.2-rc.5", "0.2.2-rc.5", "exact", true],
    ["0.3.0-rc.2", "0.3.0-rc.2", "exact", true],
    ["0.3.0-rc.3", "0.3.0-rc.3", "exact", true],
    ["0.3.0-rc.1", "0.2.2-rc.5", "fallback", false],
    ["0.2.2-rc.4", "0.2.2-rc.3", "fallback", false],
    ["0.3.0-rc.4", "0.3.0-rc.4", "exact", true],
    ["0.3.0-rc.5", "0.3.0-rc.5", "exact", true],
    ["0.3.0-rc.6", "0.3.0-rc.5", "fallback", false],
    ["0.4.0-rc.1", "0.4.0-rc.1", "exact", true],
    ["0.4.0-rc.2", "0.4.0-rc.2", "exact", true],
    ["9.9.9", "0.4.0-rc.2", "fallback", false],
    ["0.2.1-rc.1", "0.2.0-rc.2", "fallback", false],
    [undefined, "0.2.0-rc.2", "fallback", false],
  ]) {
    const body = toJSON(result(version)),
      c = body.catalog;
    assert(c, "Missing catalogue evidence for " + version);
    assert.equal(c.targetVersion, version ?? null);
    assert.equal(c.referenceVersion, reference);
    assert.equal(c.selection, selection);
    assert.equal(c.verified, verified);
    assert.match(c.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(c.certifiedVersions, [reference]);
    assert.match(c.scope, /不代表业务验收/);
    if (!verified) assert.match(c.warning, /未认证/);
  }
});

test("explicit catalogues cannot self-certify even when claiming the target version or copying known bytes", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-catalog-"));
  try {
    const custom = path.join(tmp, "custom.json");
    fs.writeFileSync(
      custom,
      JSON.stringify({ _dshVersion: "9.9.9", host: {}, client: {} }),
    );
    for (const file of [
      custom,
      path.join(root, "rules/dsh-api-catalog-0.2.1-rc.2.json"),
    ]) {
      const c = toJSON(result("9.9.9", file)).catalog;
      assert(c);
      assert.equal(c.verified, false);
      assert.equal(c.selection, "override");
      assert.deepEqual(c.certifiedVersions, []);
      assert.match(c.warning, /未认证/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("changed bundled bytes fail closed and upgrade support cannot exceed the reviewed registry", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-catalog-pin-"));
  try {
    fs.mkdirSync(path.join(tmp, "rules"));
    for (const entry of CATALOG_REFERENCES) {
      assert.equal(
        Object.isFrozen(entry),
        true,
        "Catalogue reference must be immutable",
      );
      const source = path.join(root, "rules", entry.file),
        target = path.join(tmp, "rules", entry.file);
      fs.copyFileSync(source, target);
      assert.equal(loadCatalog(tmp, entry.version).evidence.verified, true);
      fs.appendFileSync(target, " ");
      assert.throws(() => loadCatalog(tmp, entry.version), /摘要/);
    }
    assert.deepEqual(
      [...SUPPORTED_PREVIEW_VERSIONS].sort(),
      CATALOG_REFERENCES.map((c) => c.version).sort(),
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("fallback warning and reference digest remain visible in text, quiet and sanitized issue export", () => {
  const raw = result("9.9.9"),
    body = toJSON(raw);
  for (const text of [
    render(raw, {}),
    render(raw, { quiet: true }),
    renderIssueReport(body),
  ]) {
    assert.match(text, /9\.9\.9/);
    assert.match(text, /0\.4\.0-rc\.2/);
    assert.match(text, /未认证/);
    assert.ok(text.includes(latestDigest));
  }
});

test("report contract rejects forged future certification, catalogue version and digest", () => {
  const original = toJSON(result("9.9.9"));
  assert(original.catalog);
  for (const mutate of [
    (b) => (b.catalog.verified = true),
    (b) => (b.catalog.referenceVersion = "9.9.9"),
    (b) => (b.catalog.sha256 = "0".repeat(64)),
    (b) => (b.catalog.targetVersion = "0.2.1-rc.2"),
    (b) => b.catalog.certifiedVersions.push("9.9.9"),
    (b) => (b.catalog.warning = null),
  ]) {
    const body = structuredClone(original);
    mutate(body);
    assert.throws(() => assertReportBody(body), /catalog/);
  }
});

test("panel displays the actual target, reference digest and fallback warning without hiding plugin rows", async () => {
  const report = toJSON(result("9.9.9"));
  const data = {
    schemaVersion: 1,
    kind: "plugin-compat-check/report",
    ok: true,
    error: null,
    exitCode: report.exitCode,
    toolVersion: report.toolVersion,
    baseline: null,
    report,
    computedAt: "2026-10-22T00:00:00Z",
    nodeModules: nm,
  };
  const h = await panelHarness(data);
  assert.match(h.text(), /9\.9\.9/);
  assert.match(h.text(), /未认证/);
  h.field("展开查看目录与覆盖限制").props.onClick();
  h.render();
  assert.match(h.text(), /参考目录.*0\.4\.0-rc\.2/);
  assert.match(h.text(), /未认证/);
  assert.ok(h.text().includes(latestDigest));
  assert(h.rows().length > 0);
  h.dispose();
});
