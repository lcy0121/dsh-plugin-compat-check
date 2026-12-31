#!/usr/bin/env node
/** Offline gate. Only the separate --live runner may launch a host or write fixtures. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeBusinessVerification } from "../lib/business-verification.mjs";
import { TOOL_VERSION } from "../lib/version.mjs";
import { createRegression } from "./real-regression.mjs";
import { savedDocumentBytes } from "./business-sidebar.mjs";
import { marketPhases } from "./business-market.mjs";
import { holdoutPostconditions } from "./business-holdout.mjs";

function check(ok) {
  if (!ok) throw Error("Incomplete or inconsistent business postconditions");
}
const digest = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

// Reconstruct postconditions from the captured state, before scoring against
// the fixed plan. Do not infer persistence from a successful HTTP response.
export function verifyPostconditions(row) {
  const { observed: o, featureId, caseId } = row;
  const phase = caseId.split(".").at(-1);
  let persisted, uiAfterReload;
  if (featureId.startsWith("sidebar.editor.")) {
    const e = row.byteEvidence;
    const encoding = featureId.slice("sidebar.editor.".length);
    const requested = createHash("sha256")
      .update(savedDocumentBytes(phase + " 中文 🐟\nsecond line\n", encoding))
      .digest("hex");
    check(
      e?.encoding === encoding &&
        e.requestedSha256 === requested &&
        [e.beforeSha256, e.actualSha256, e.reloadedSha256].every(digest) &&
        e.beforeSha256 !== requested,
    );
    persisted = e.actualSha256 === requested && e.reloadedSha256 === requested;
    uiAfterReload = e.reloadedTextMatched;
    check(
      e.previousBytesPreserved ===
        (e.actualSha256 === e.beforeSha256 &&
          e.reloadedSha256 === e.beforeSha256),
    );
  } else if (featureId === "market.note" || featureId === "market.favorite") {
    const e = row.marketEvidence;
    const note = featureId === "market.note";
    const requested = note
      ? "business-note-" + phase
      : marketPhases.find((p) => p.id === phase)?.favorite;
    check(
      e &&
        e.requested === requested &&
        [e.before, e.stored].every(
          (v) => v === null || typeof v === (note ? "string" : "boolean"),
        ) &&
        [e.controlAfterReload, e.valueVisible].every(
          (v) => typeof v === "boolean",
        ),
    );
    persisted =
      o.actionAvailable && e.before !== requested && e.stored === requested;
    uiAfterReload = o.actionAvailable && e.controlAfterReload && e.valueVisible;
    if (!o.actionAvailable || o.requestStatus === 503)
      check(e.stored === e.before);
  } else {
    const e = row.holdoutEvidence;
    check(
      featureId === "todo.create" &&
        e?.family === "todo" &&
        digest(e.diskSha256) &&
        digest(e.reloadedSha256) &&
        Array.isArray(e.reloadedTitles),
    );
    const result = holdoutPostconditions(e);
    check(
      result.requestStatus === o.requestStatus &&
        result.actionAvailable === o.actionAvailable,
    );
    ({ persisted, uiAfterReload } = result);
  }
  check(
    typeof persisted === "boolean" &&
      typeof uiAfterReload === "boolean" &&
      persisted === o.persisted &&
      uiAfterReload === o.uiAfterReload,
  );
  return {
    actionAvailable: o.actionAvailable,
    requestStatus: o.requestStatus ?? null,
    persisted,
    uiAfterReload,
  };
}

export function businessGate(root, host) {
  if (!/^0\.(?:3\.0-rc\.[345]|4\.0-rc\.[12])$/.test(host))
    throw Error("Select an exact 0.3.0-rc.3–5 or 0.4.0-rc.1–2 host");
  const rows = [];
  const replay = createRegression(host).replayRegression(path.resolve(root), {
    onValidated({ repeat, pin, predictions, labels }) {
      check(labels.toolVersion === TOOL_VERSION && labels.dshVersion === host);
      for (const row of labels.rows) {
        const prediction = predictions.rows.find(
          (p) => p.featureId === row.featureId,
        );
        rows.push({
          repeat,
          package: pin.package,
          version: pin.version,
          artifactSha256: pin.publishedTarballSha256,
          caseId: row.caseId,
          staticRisk: prediction.flagged,
          ...verifyPostconditions(row),
        });
      }
    },
  });
  if (
    replay.status !== "passed" ||
    replay.summary.verifiedAdmissionRejections !==
      (["0.4.0-rc.1", "0.4.0-rc.2"].includes(host) ? 12 : 8) ||
    (["0.4.0-rc.1", "0.4.0-rc.2"].includes(host) &&
      replay.summary.notRunDueToAdmission !== 26)
  ) {
    const failed = replay.entries.find((e) => e.status !== "passed");
    throw Error(
      "Two complete rounds with all verified rejections required: " +
        (failed?.relative ?? "incomplete cohort"),
    );
  }
  return makeBusinessVerification(host, TOOL_VERSION, rows);
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const [host, root, ...extra] = process.argv.slice(2);
    if (!root || extra.length)
      throw Error(
        "Usage: node tools/business-gate.mjs <dsh-version> <two-round-directory>",
      );
    const report = businessGate(root, host);
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    process.exitCode = report.gate === "passed" ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 3;
  }
}
