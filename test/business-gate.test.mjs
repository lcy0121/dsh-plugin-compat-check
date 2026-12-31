import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  assessAction,
  makeBusinessVerification,
  validateBusinessVerification,
} from "../lib/business-verification.mjs";
import { verifyPostconditions, businessGate } from "../tools/business-gate.mjs";
import { registryCohort } from "../tools/business-rc30.mjs";
import { savedDocumentBytes } from "../tools/business-sidebar.mjs";
import { TOOL_VERSION } from "../lib/version.mjs";

const host = "0.3.0-rc.5";
function sample(version = host) {
  const { manifest } = registryCohort(version);
  return [1, 2].flatMap((repeat) =>
    manifest.suites
      .filter((pin) => !pin.admission)
      .flatMap((pin) =>
        pin.cases.map((c) => ({
          repeat,
          package: pin.package,
          version: pin.version,
          artifactSha256: pin.publishedTarballSha256,
          caseId: c.caseId,
          staticRisk: false,
          ...c.observed,
          requestStatus: c.observed.requestStatus ?? null,
        })),
      ),
  );
}
test("the fixed cohort covers two independent rounds and separates static, request and business results", () => {
  for (const version of ["0.3.0-rc.3", "0.3.0-rc.4", host]) {
    const report = makeBusinessVerification(
      version,
      TOOL_VERSION,
      sample(version),
    );
    assert.equal(report.gate, "passed");
    assert.deepEqual(report.summary, {
      detected: 18,
      missed: 0,
      falsePositives: 0,
      clean: 24,
      unverified: 0,
    });
    assert.equal(report.rows.filter((r) => r.runtime === "failed").length, 10);
    assert.equal(
      report.rows.filter((r) => r.runtime === "unverified").length,
      4,
    );
    assert.equal(
      report.rows.filter(
        (r) => r.reason === "reload-mismatch" && r.runtime === "pass",
      ).length,
      4,
    );
    assert.ok(
      validateBusinessVerification(JSON.parse(JSON.stringify(report))).valid,
    );
  }
});
test("runtime classifier has no access to answers and a 200 cannot establish persistence", () => {
  assert.equal(assessAction({}).business, "unverified");
  const obs = {
    actionAvailable: true,
    requestStatus: 200,
    persisted: false,
    uiAfterReload: true,
  };
  for (const outcome of ["failed", "passed"])
    assert.deepEqual(
      assessAction({ ...obs, outcome, control: "none", caseId: "healthy" }),
      { runtime: "pass", business: "failed", reason: "not-persisted" },
    );
  const data = sample();
  Object.assign(
    data.find((r) => r.requestStatus === 503),
    { requestStatus: 200, persisted: true, uiAfterReload: true },
  );
  data[0].persisted = false;
  data[1].staticRisk = true;
  const report = makeBusinessVerification(host, TOOL_VERSION, data);
  assert.equal(report.gate, "failed");
  assert.equal(report.summary.missed, 1);
  assert.equal(report.summary.falsePositives, 1);
  assert.equal(report.rows[1].business, "pass");
  assert.ok(validateBusinessVerification(report).valid);
});
test("reject partial or duplicate rounds, changed pins, unsupported hosts and forged summaries", () => {
  const report = makeBusinessVerification(host, TOOL_VERSION, sample());
  for (const change of [
    (r) => r.rows.pop(),
    (r) => (r.rows[0] = r.rows[1]),
    (r) => (r.rows[0].repeat = 2),
    (r) => (r.rows[0].artifactSha256 = "0".repeat(64)),
    (r) => (r.rows[0].business = "failed"),
    (r) => (r.rows[0].injected = true),
    (r) => (r.rows[0].actionAvailable = false),
    (r) => (r.rows[0].reason = "request-failed"),
    (r) => (r.rows[0].runtime = "failed"),
    (r) => (r.rows[0].extra = "extra"),
    (r) => (r.summary.detected = 17),
    (r) => (r.gate = "failed"),
    (r) => (r.dshVersion = "0.3.0-rc.6"),
  ]) {
    const copy = structuredClone(report);
    change(copy);
    assert.equal(validateBusinessVerification(copy).valid, false);
  }
  assert.throws(() => businessGate(".", "0.3.0-rc.6"));
});
test("offline verification checks encoded bytes and independent reload observations", () => {
  const encoding = "utf16le";
  const digest = createHash("sha256")
    .update(savedDocumentBytes("healthy 中文 🐟\nsecond line\n", encoding))
    .digest("hex");
  const observed = {
    actionAvailable: true,
    requestStatus: 200,
    persisted: true,
    uiAfterReload: true,
  };
  const editor = {
    observed,
    featureId: "sidebar.editor.utf16le",
    caseId: "sidebar.editor.utf16le.healthy",
    byteEvidence: {
      encoding,
      beforeSha256: "a".repeat(64),
      actualSha256: digest,
      reloadedSha256: digest,
      requestedSha256: digest,
      previousBytesPreserved: false,
      reloadedTextMatched: true,
    },
  };
  assert.deepEqual(verifyPostconditions(editor), observed);
  for (const key of ["actualSha256", "reloadedSha256", "requestedSha256"]) {
    const copy = structuredClone(editor);
    copy.byteEvidence[key] = "b".repeat(64);
    assert.throws(() => verifyPostconditions(copy));
  }
  const market = {
    observed,
    featureId: "market.note",
    caseId: "market.note.healthy",
    marketEvidence: {
      before: null,
      stored: "business-note-healthy",
      requested: "business-note-healthy",
      controlAfterReload: true,
      valueVisible: true,
    },
  };
  assert.deepEqual(verifyPostconditions(market), observed);
  market.marketEvidence.stored = null;
  assert.throws(() => verifyPostconditions(market));
  market.marketEvidence.stored = market.marketEvidence.requested;
  market.marketEvidence.valueVisible = false;
  assert.throws(() => verifyPostconditions(market));
});

for (const version of ["0.4.0-rc.1", "0.4.0-rc.2"])
  test(
    version +
      " scores only the complete sidebar cohort, never the rejected packages",
    () => {
      const rows = sample(version);
      const report = makeBusinessVerification(version, TOOL_VERSION, rows);
      assert.equal(report.gate, "passed");
      assert.equal(report.summary.detected, 4);
      assert.equal(report.summary.clean, 12);
      assert.equal(report.rows.length, 16);
      assert.ok(validateBusinessVerification(report).valid);
      assert.throws(() =>
        makeBusinessVerification(version, TOOL_VERSION, sample()),
      );
      assert.throws(() =>
        makeBusinessVerification(version, TOOL_VERSION, [
          sample()[9],
          ...rows.slice(1),
        ]),
      );
      assert.throws(() => makeBusinessVerification(host, TOOL_VERSION, rows));
    },
  );
