import { parentPort, workerData } from "node:worker_threads";
import { bindsBundleRows } from "./bundle-selection.mjs";
import { extractWithProvenance } from "./extract.mjs";
import { buildVerdicts } from "./verdict.mjs";
import { sealReportBody } from "./contracts.mjs";
import { TOOL_VERSION } from "./version.mjs";

import { readStaticFile } from "./static-input.mjs";
import { sha256 } from "./upgrade-input.mjs";

try {
  const { nm, current, target, rulesFile, artifact } = workerData;
  const rulesBytes = readStaticFile(rulesFile, 8 * 1024 * 1024);
  const rules = JSON.parse(rulesBytes);
  const catalog = {
    host: { ...current.catalog.host, ...target.catalog.host },
    client: { ...current.catalog.client, ...target.catalog.client },
  };
  // Always use the same frozen input. Re-select rows only if the two hosts
  // resolve packages differently. Bare-name recognition uses the same union.
  const cache = new Map();
  const reportFor = (item) => {
    const key = bindsBundleRows(item.version);
    if (!cache.has(key)) {
      if (key && !workerData.frozenBinding)
        throw Error("Missing captured package selection");
      const extracted = extractWithProvenance(nm, {
        catalog,
        dshVersion: item.version,
        frozenBinding: key ? workerData.frozenBinding : undefined,
      });
      if (key) {
        // Include alias/collision decisions made by the common inventory pass.
        const rows = Object.entries(extracted.report.perPlugin)
          .filter(([, p]) => p.packageSelection)
          .map(([name, p]) => ({ name, ...p.packageSelection }));
        if (rows.length) artifact.bundleRows = rows;
      }
      cache.set(key, extracted);
    }
    const extracted = cache.get(key);
    return sealReportBody({
      ...buildVerdicts({
        report: extracted.report,
        hostSurface: null,
        entryStates: [],
        rules,
        catalog: item.catalog,
        dshVersion: item.version,
      }),
      toolVersion: TOOL_VERSION,
      catalog: item.evidence,
      inputs: {
        mode: "static-version-comparison",
        artifactSha256: artifact.sha256,
        hasRuntimeSurface: false,
      },
      extraction: {
        scanComplete: extracted.report.scanComplete,
        diagnostics: extracted.report.diagnostics,
        manifests: extracted.report.manifests,
      },
      baseline: null,
      cache: null,
    });
  };
  parentPort.postMessage({
    ok: true,
    value: {
      artifact,
      rulesIdentity: {
        file: "rules/severity.json",
        sha256: sha256(rulesBytes),
      },
      currentReport: reportFor(current),
      targetReport: reportFor(target),
    },
  });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error.message });
}
