// Browser-safe, offline evidence for the fixed 0.3.0 rc.3–5 and 0.4.0 rc.1–2 cohort.
// The classifier never sees case IDs, fault controls or expected outcomes.
export function assessAction({
  actionAvailable,
  requestStatus,
  persisted,
  uiAfterReload,
}) {
  const runtime =
    requestStatus == null
      ? "unverified"
      : requestStatus >= 200 && requestStatus < 300
        ? "pass"
        : "failed";
  const reason =
    actionAvailable === false
      ? "control-unavailable"
      : runtime === "failed"
        ? "request-failed"
        : persisted === false
          ? "not-persisted"
          : uiAfterReload === false
            ? "reload-mismatch"
            : null;
  const business = reason
    ? "failed"
    : runtime === "pass" && actionAvailable && persisted && uiAfterReload
      ? "pass"
      : "unverified";
  return { runtime, business, reason };
}

const kind = "plugin-compat-check/business-verification";
const fullPlan = new Map();
function pin(name, version, sha, features, phases) {
  for (const feature of features)
    for (const phase of phases) {
      fullPlan.set([name, version, feature + "." + phase].join("/"), {
        sha,
        injected: phase !== "healthy" && phase !== "recovered",
      });
    }
}
const editors = ["sidebar.editor.utf8-bom", "sidebar.editor.utf16le"];
const actions = ["healthy", "blocked", "recovered"];
pin(
  "dsh-better-sidebar",
  "0.34.1",
  "b8a267f7b307f4f2c2d57a34ead324246073004e0d7200ed9a48fbe3af4fc549",
  editors,
  ["healthy"],
);
pin(
  "dsh-better-sidebar",
  "0.35.1",
  "05f7d18476b805facc821f70fffe71624c84e4566a0520be5839a63c16434ae6",
  editors,
  actions,
);
// 0.4.0 rc.1 and rc.2 reject the frozen Market and Todo packages before action execution.
const sidebarPlan = new Map(fullPlan);
pin(
  "dshmarket",
  "1.88.2",
  "693e20a2f8550f63c7e01101b9a3bbf6ca1aa9ea295719dc70192afcd69714f6",
  ["market.note", "market.favorite"],
  [...actions, "missing-before", "missing-after"],
);
pin(
  "dsh-global-todo",
  "0.13.2",
  "f872d67d7ba27f073e444f88cd00facf6825320b67f22fc68a4ef1f4c201eda7",
  ["todo.create"],
  actions,
);
function requireEvidence(ok) {
  if (!ok) throw Error("Invalid or incomplete fixed business evidence");
}
export function makeBusinessVerification(
  dshVersion,
  toolVersion,
  observations,
) {
  const plan = ["0.4.0-rc.1", "0.4.0-rc.2"].includes(dshVersion)
    ? sidebarPlan
    : fullPlan;
  requireEvidence(
    typeof dshVersion === "string" &&
      /^0\.(?:3\.0-rc\.[345]|4\.0-rc\.[12])$/.test(dshVersion) &&
      typeof toolVersion === "string" &&
      /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(toolVersion) &&
      Array.isArray(observations) &&
      observations.length === plan.size * 2,
  );
  const seen = new Set();
  const summary = {
    detected: 0,
    missed: 0,
    falsePositives: 0,
    clean: 0,
    unverified: 0,
  };
  const rows = observations.map(
    ({
      repeat,
      package: name,
      version,
      artifactSha256,
      caseId,
      staticRisk,
      actionAvailable,
      requestStatus,
      persisted,
      uiAfterReload,
    }) => {
      requireEvidence(
        [name, version, caseId].every(
          (v) => typeof v === "string" && !v.includes("/"),
        ),
      );
      const id = [name, version, caseId].join("/");
      const expected = plan.get(id);
      requireEvidence(
        expected &&
          expected.sha === artifactSha256 &&
          [1, 2].includes(repeat) &&
          !seen.has(repeat + id),
      );
      seen.add(repeat + id);
      requireEvidence(
        typeof staticRisk === "boolean" &&
          [actionAvailable, persisted, uiAfterReload].every(
            (v) => typeof v === "boolean",
          ) &&
          (actionAvailable
            ? Number.isInteger(requestStatus) &&
              requestStatus >= 100 &&
              requestStatus <= 599
            : requestStatus === null && !persisted && !uiAfterReload),
      );
      const observation = {
        actionAvailable,
        requestStatus,
        persisted,
        uiAfterReload,
      };
      const assessment = assessAction(observation);
      const injected = expected.injected;
      const failed = assessment.business === "failed";
      const metric =
        assessment.business === "unverified"
          ? "unverified"
          : injected
            ? failed
              ? "detected"
              : "missed"
            : failed
              ? "falsePositives"
              : "clean";
      summary[metric]++;
      return {
        repeat,
        package: name,
        version,
        artifactSha256,
        caseId,
        staticRisk,
        ...observation,
        ...assessment,
        injected,
      };
    },
  );
  const gate =
    summary.detected + summary.clean === observations.length
      ? "passed"
      : "failed";
  return {
    schemaVersion: 1,
    kind,
    dshVersion,
    toolVersion,
    rows,
    summary,
    gate,
  };
}
function sameFields(a, b) {
  return (
    !!a &&
    typeof a === "object" &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(b).every((k) => Object.hasOwn(a, k) && a[k] === b[k])
  );
}
export function validateBusinessVerification(value) {
  try {
    const report = makeBusinessVerification(
      value.dshVersion,
      value.toolVersion,
      value.rows,
    );
    requireEvidence(
      sameFields(value, {
        ...report,
        rows: value.rows,
        summary: value.summary,
      }) &&
        sameFields(value.summary, report.summary) &&
        report.rows.every((r, i) => sameFields(value.rows[i], r)),
    );
    return { valid: true, value: report };
  } catch {
    return {
      valid: false,
      errors: ["Invalid or incomplete fixed business evidence"],
    };
  }
}
