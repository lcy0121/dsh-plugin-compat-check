import { linuxAcceptanceMatrix } from "../tools/acceptance-target.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import YAML from "yaml";
import { validateUi018Evidence } from "../tools/ci-ui018.mjs";
function complete() {
  return {
    ok: true,
    applicable: true,
    dshVersion: "0.2.1-rc.3",
    artifactSha256: "a".repeat(64),
    uiI18n: {
      realBrowser: true,
      hostLanguage: true,
      threeLanguages: true,
      findingSpacing: true,
      draftPreserved: true,
      identityPreserved: true,
      narrowAndTheme: true,
      canonicalReportUnchanged: true,
    },
    localHistory: {
      realBrowser: true,
      explicitSnapshotSave: true,
      snapshotSaves: Array.from({ length: 2 }, () => ({
        clicked: true,
        requests: 1,
        payloadMatched: true,
        reportMatched: true,
        status: 200,
        finished: true,
        failed: false,
        listed: true,
      })),
      archiveCapacityFreed: true,
      referenceImportOnly: true,
      fullExportPreview: true,
      comparison: true,
      criteriaMismatchNeutral: true,
      explicitDelete: true,
      originalReportAndBaselineUnchanged: true,
    },
    ui: { available: true, reenabled: true, httpRestored: true },
    cleanup: { privateRootRemoved: true },
    networkGuard: { productionRequests: 0 },
    ui018: {
      initial: { order: true, collapsed: true, styles: 1 },
      layout: { first: 240, second: 280 },
      keyboard: true,
      stylesRemovedAndRecovered: true,
      colors: { light: "white", dark: "black" },
    },
    httpAuth: {
      realHost: true,
      missingAndForgedDenied: true,
      launchBearerAndQueryNotBypasses: true,
      officialSignedCookieExpiry: true,
      sameOriginCookieRecovery: true,
    },
    ui018Recovery: {
      realBrowser: true,
      draftPreserved: true,
      editorIdentityAndFocusPreserved: true,
      staleSaveDisabled: true,
      copyAndDiscard: true,
    },
    ui018P2: {
      realBrowser: true,
      mainPageSize: 50,
      loaderPageSize: 50,
      allFixturePagesVisited: true,
      filteringResetsPage: true,
      fullExport: true,
    },
    ui018Hardening: {
      realBrowser: true,
      findingPageSize: 50,
      completeExport: true,
      actualSamplingTruncation: true,
      propertyValuesAbsent: true,
    },
    reviewNavigation: {
      realBrowser: true,
      bidirectional: true,
      identityBound: true,
      filters: true,
      keyboardFocus: true,
      originalReportUnchanged: true,
    },
  };
}
test("UI CI evidence gate rejects unavailable, incomplete, wrong-host and wrong-artifact acceptance", () => {
  const good = complete();
  for (const missing of [
    { requests: 2 },
    { status: 403 },
    { failed: true },
    { payloadMatched: false },
    { reportMatched: false },
    { listed: false },
    { finished: false },
  ]) {
    const bad = complete();
    Object.assign(bad.localHistory.snapshotSaves[1], missing);
    assert.throws(
      () => validateUi018Evidence(bad, good.artifactSha256),
      /two explicit snapshot saves/,
    );
  }
  assert.equal(validateUi018Evidence(good, "a".repeat(64)), true);
  for (const patch of [
    { ok: false },
    { applicable: false },
    { dshVersion: "0.2.1-rc.2" },
    { artifactSha256: "b".repeat(64) },
    { ui: { available: false } },
    { ui018P2: undefined },
    { reviewNavigation: undefined },
    { uiI18n: undefined },
    { uiI18n: { ...good.uiI18n, findingSpacing: false } },
    { networkGuard: { productionRequests: 1 } },
  ])
    assert.throws(() =>
      validateUi018Evidence({ ...good, ...patch }, "a".repeat(64)),
    );
  for (const key of [
    "ui018",
    "httpAuth",
    "ui018Recovery",
    "ui018P2",
    "ui018Hardening",
    "reviewNavigation",
    "localHistory",
    "uiI18n",
    "cleanup",
  ]) {
    const value = structuredClone(good);
    value[key] = {};
    assert.throws(() => validateUi018Evidence(value, "a".repeat(64)), key);
  }
});
test("rc.3 Linux workflow runs all UI acceptance through a single-artifact evidence gate and archives failures", () => {
  const workflow = YAML.parse(
      fs.readFileSync(
        new URL("../.github/workflows/test.yml", import.meta.url),
        "utf8",
      ),
    ),
    job = workflow.jobs["linux-live"];
  const step = job.steps.find((step) =>
    step.run?.includes("tools/ci-ui018.mjs"),
  );
  assert(step);
  assert.equal(step.if, "matrix.fullUI");
  assert.match(step.run, /linux-ui018/);
  assert(
    job.steps.indexOf(step) <
      job.steps.findIndex((s) => s.run?.includes("linux-chrome-startup.tap")),
  );
  const preparation = job.steps.find((s) =>
    s.name?.startsWith("Prepare preinstalled"),
  );
  assert.match(preparation.run, /RUNNER_TEMP\/linux-chrome-preparation/);
  const upload = job.steps.find((step) =>
    step.uses?.startsWith("actions/upload-artifact"),
  );
  assert.equal(upload.if, "always()");
  assert.match(upload.with.path, /linux-ui018\//);
});

test("npm pack metadata survives lifecycle hook stdout without accepting ambiguous artifacts", async () => {
  const { packedFilename } = await import("../tools/ci-ui018.mjs");
  const metadata = JSON.stringify(
    [{ filename: "dsh-plugin-compat-check-0.1.7.tgz" }],
    null,
    2,
  );
  assert.equal(
    packedFilename(
      "[stage-skill] unchanged\n[unstage-kernel] removed\n" + metadata,
    ),
    "dsh-plugin-compat-check-0.1.7.tgz",
  );
  for (const value of [
    "not-json",
    "[]",
    JSON.stringify([{ filename: "../escape.tgz" }]),
    JSON.stringify([{ filename: "one.tgz" }, { filename: "two.tgz" }]),
  ])
    assert.throws(() => packedFilename(value));
});

test("rc.5 UI gate binds the requested host and requires separate protocol and model evidence", () => {
  const good = {
    ...complete(),
    dshVersion: "0.2.1-rc.5",
    noCredentialDiscovery: true,
    rc3Navigation: {
      blankReuse: true,
      presetIsolation: true,
      defaultKeep: true,
      append: true,
      legacyReplace: true,
      explicitPolicyPrecedence: true,
      detailAndBadge: true,
      createDraftOnly: true,
      menus: [0, 1, 2].map(() => ({
        browseMainList: true,
        createDraftOnly: true,
      })),
    },
    apiSemantics: {
      exactVersion: "0.2.1-rc.5",
      realBrowser: true,
      installedArtifact: true,
    },
    issues023: {
      realHost: true,
      installedArtifact: true,
      strictToolPipeline: true,
      noArgumentTool: true,
      activeProfile: true,
      settingsProfile: true,
      cachedWithoutInvalidation: true,
      explicitFailure: true,
      staticUpgrade: true,
      runtimeWrites: 5,
    },
    rc5Protocol: {
      actualAcp: true,
      catalogDiagnosticsStderr: true,
      mcpResources: true,
      stdoutJsonRpc: true,
      cleaned: true,
    },
    modelListing: {
      firstUseWait: true,
      failureFallback: true,
      lastGoodRetained: true,
      deadline: true,
      productionRequests: 0,
      modelCalls: 0,
    },
  };
  assert.equal(validateUi018Evidence(good, "a".repeat(64), "0.2.1-rc.5"), true);
  const rc22 = {
    ...structuredClone(good),
    dshVersion: "0.2.2-rc.1",
    runtimeNode: "24.21.0",
  };
  rc22.apiSemantics.exactVersion = "0.2.2-rc.1";
  rc22.modelListing.changeNotifications = 1;
  rc22.modelListing.settingsReads = 1;
  assert.throws(
    () => validateUi018Evidence(rc22, "a".repeat(64), "0.2.2-rc.1"),
    /locale fallback/,
  );
  rc22.uiI18n.hostLocaleFallbacks = ["ja", "es", "fr", "de", "ru", "pt"];
  assert.equal(validateUi018Evidence(rc22, "a".repeat(64), "0.2.2-rc.1"), true);
  for (const version of ["0.2.2-rc.2", "0.2.2-rc.3", "0.2.2-rc.5"]) {
    const newer = structuredClone(rc22);
    newer.dshVersion = newer.apiSemantics.exactVersion = version;
    assert.throws(
      () => validateUi018Evidence(newer, "a".repeat(64), version),
      /viewport/,
    );
    newer.ui018.viewportControls = {
      realBrowser: true,
      pageZoom: true,
      visualViewportPan: true,
      scrolling: true,
      nativeControls: true,
      controls: [1.25, 1.5].map((scale) => ({
        scale,
        offsetTop: 30,
        offsetLeft: 0,
        pointerToggleAndRestore: true,
        scroll: {
          before: [{ top: 0, left: 0 }],
          displaced: [{ top: 25, left: 0 }],
        },
      })),
    };
    assert.equal(validateUi018Evidence(newer, "a".repeat(64), version), true);
    for (const control of newer.ui018.viewportControls.controls)
      control.offsetTop = 0;
    assert.throws(
      () => validateUi018Evidence(newer, "a".repeat(64), version),
      /pointer controls/,
    );
  }
  rc22.modelListing.changeNotifications = 0;
  assert.throws(
    () => validateUi018Evidence(rc22, "a".repeat(64), "0.2.2-rc.1"),
    /change notification/,
  );
  for (const patch of [
    { dshVersion: "0.2.1-rc.3" },
    { rc5Protocol: undefined },
    { issues023: undefined },
    { issues023: { runtimeWrites: 0 } },
    { modelListing: undefined },
    { apiSemantics: undefined },
    { rc3Navigation: undefined },
    { noCredentialDiscovery: false },
    { cleanup: { privateRootRemoved: false } },
  ])
    assert.throws(() =>
      validateUi018Evidence(
        { ...good, ...patch },
        "a".repeat(64),
        "0.2.1-rc.5",
      ),
    );
  assert.throws(() => validateUi018Evidence(good, "a".repeat(64), "latest"));
});

test("rc.5 evidence cannot omit extended navigation and exact-version semantic checks", () => {
  const good = {
    ...complete(),
    dshVersion: "0.2.1-rc.5",
    issues023: {
      realHost: true,
      installedArtifact: true,
      strictToolPipeline: true,
      noArgumentTool: true,
      activeProfile: true,
      settingsProfile: true,
      cachedWithoutInvalidation: true,
      explicitFailure: true,
      staticUpgrade: true,
      runtimeWrites: 5,
    },
    rc5Protocol: {
      actualAcp: true,
      catalogDiagnosticsStderr: true,
      mcpResources: true,
      stdoutJsonRpc: true,
      cleaned: true,
    },
    modelListing: {
      firstUseWait: true,
      failureFallback: true,
      lastGoodRetained: true,
      deadline: true,
      productionRequests: 0,
      modelCalls: 0,
    },
  };
  assert.throws(() =>
    validateUi018Evidence(good, "a".repeat(64), "0.2.1-rc.5"),
  );
});

test("candidate receipt admission binds identical archive bytes to the selected source and commit", async () => {
  const { validateCandidateReceipt } = await import("../tools/ci-ui018.mjs");
  const source = {
    sha256: "a".repeat(64),
    commit: "b".repeat(40),
    dirty: false,
  };
  const receipt = {
    ok: true,
    buildOnly: true,
    sourceSha256: source.sha256,
    sourceCommit: source.commit,
    sourceDirty: false,
    artifact: { sha256: "c".repeat(64), filename: "candidate.tgz" },
  };
  assert.equal(validateCandidateReceipt(receipt, source, "c".repeat(64)), true);
  for (const patch of [
    { ok: false },
    { sourceSha256: "d".repeat(64) },
    { sourceCommit: "e".repeat(40) },
    { sourceDirty: true },
    { artifact: { sha256: "f".repeat(64) } },
  ])
    assert.throws(() =>
      validateCandidateReceipt(
        { ...receipt, ...patch },
        source,
        "c".repeat(64),
      ),
    );
});

test("0.4.0-rc.2 Linux plan preserves old targets and consumes one candidate built by its prerequisite job", () => {
  const w = YAML.parse(
    fs.readFileSync(
      new URL("../.github/workflows/test.yml", import.meta.url),
      "utf8",
    ),
  );
  const job = w.jobs["linux-live"];
  assert.equal(
    job.strategy.matrix,
    "${{ fromJSON(needs.candidate.outputs.linux) }}",
  );
  assert.deepEqual(
    linuxAcceptanceMatrix().include.map(({ dsh }) => dsh),
    [
      "0.2.0-rc.2",
      "0.2.1-rc.2",
      "0.2.1-rc.3",
      "0.2.1-rc.5",
      "0.2.2-rc.1",
      "0.2.2-rc.2",
      "0.2.2-rc.3",
      "0.2.2-rc.5",
      "0.3.0-rc.2",
      "0.3.0-rc.3",
      "0.3.0-rc.4",
      "0.3.0-rc.5",
      "0.4.0-rc.1",
      "0.4.0-rc.2",
    ],
  );
  assert.deepEqual(job.needs, ["candidate"]);
  assert.equal(w.jobs.candidate.needs, undefined);
  const full = linuxAcceptanceMatrix();
  const branch = "refs/heads/0.2.11-dev";
  assert.deepEqual(
    linuxAcceptanceMatrix("push", branch).include.map((row) => row.dsh),
    ["0.4.0-rc.2"],
  );
  for (const [event, ref] of [
    ["push", "refs/heads/main"],
    ["push", "refs/tags/v0.2.11"],
    ["pull_request", branch],
    ["workflow_dispatch", branch],
  ]) {
    assert.deepEqual(linuxAcceptanceMatrix(event, ref), full);
  }
  const fixed = job.steps.find((s) => s.run?.includes("real-regression.mjs"));
  assert.equal(fixed.if, "matrix.fixedBusiness");
  const arrival = job.steps.find((s) =>
    s.run?.includes("test/client-arrival.test.mjs"),
  );
  assert.equal(arrival.if, "matrix.fixedBusiness");
  assert.equal(arrival.env.DSC_SLOW, "1");
  assert.equal(arrival.env.DSC_ACCEPTANCE_DSH_VERSION, "${{ matrix.dsh }}");
  assert.equal(arrival.shell, "bash");
  assert.deepEqual(
    linuxAcceptanceMatrix()
      .include.filter(({ fixedBusiness }) => fixedBusiness)
      .map(({ dsh }) => dsh),
    [
      "0.2.2-rc.5",
      "0.3.0-rc.2",
      "0.3.0-rc.3",
      "0.3.0-rc.4",
      "0.3.0-rc.5",
      "0.4.0-rc.1",
      "0.4.0-rc.2",
    ],
  );
  const download = job.steps.find((s) =>
    s.uses?.startsWith("actions/download-artifact@"),
  );
  assert.equal(download.with.name, "candidate-package");
  assert.equal(download.with["digest-mismatch"], "error");
  const ui = job.steps.find((s) => s.run?.includes("tools/ci-ui018.mjs"));
  assert.equal(ui.if, "matrix.fullUI");
  assert.equal(ui.env.DSC_ACCEPTANCE_DSH_VERSION, "${{ matrix.dsh }}");
  assert(job.steps.indexOf(download) < job.steps.indexOf(ui));
  assert(job.steps.indexOf(ui) < job.steps.indexOf(arrival));
  const build = w.jobs.candidate.steps.find((s) =>
    s.run?.includes("--build-only"),
  );
  assert(build);
  assert(
    job.steps.some(
      (s) => s.name?.startsWith("Install CJK") && s.if === "matrix.fullUI",
    ),
  );
});
test("rc22 cannot borrow a bare rc3 success without its strict tool and runtime evidence", () => {
  const r = { ...complete(), dshVersion: "0.2.2-rc.1", runtimeNode: "24.21.0" };
  assert.throws(
    () => validateUi018Evidence(r, "a".repeat(64), "0.2.2-rc.1"),
    /issues023/,
  );
});
