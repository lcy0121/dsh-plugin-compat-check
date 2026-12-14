/** Read-only shape probe. Output requires an explicitly private directory. */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { bounded } from "../lib/async-boundary.mjs";
import { sampleServices } from "../lib/observation.mjs";
import {
  privateDiagnostic,
  loaderObservations,
  pluginInventory,
} from "../plugin/lib/host-resources.js";
export const name = "dsh-plugin-compat-check-probe";
/** Independent gold collector: preserve raw identity and numeric loader state.
 * Never call the verdict mapper or use the extractor's manifest list here.
 */
export function captureLoaderLabels(ctx, identity) {
  const label = {
    labelVersion: 1,
    source: "loader.entries",
    ...identity,
    available: false,
    complete: true,
    entries: [],
  };
  try {
    const loader = ctx.get?.("loader", false) || ctx.loader;
    if (!loader?.entries) {
      label.complete = false;
      return label;
    }
    label.available = true;
    let inspected = 0;
    for (const entry of loader.entries()) {
      if (inspected++ >= 20000) {
        label.complete = false;
        break;
      }
      try {
        const opts = entry.options || {},
          code = entry.fiber?.state,
          disabled = entry.disabled;
        if (typeof disabled !== "boolean") {
          label.complete = false;
          continue;
        }
        label.entries.push({
          id: typeof entry.id === "string" ? entry.id : null,
          name: typeof opts.name === "string" ? opts.name : null,
          packageName:
            typeof entry.packageName === "string"
              ? entry.packageName
              : typeof opts.packageName === "string"
                ? opts.packageName
                : null,
          stateCode:
            Number.isInteger(code) && code >= 0 && code <= 5 ? code : null,
          disabled,
          group: opts.group === true,
        });
      } catch {
        label.complete = false;
      }
    }
  } catch {
    label.complete = false;
  }
  return label;
}

// The manager can corroborate a loader entry. It cannot establish a Fiber
// state, and rc.2 does not guarantee a package version or path on every row.
async function readInventory(ctx, signal) {
  try {
    return await bounded(
      () => {
        const manager = ctx.get?.("pluginManager", false);
        return typeof manager?.listPlugins === "function"
          ? pluginInventory(manager)
          : null;
      },
      { timeoutMs: 1500, signal, label: "Plugin inventory" },
    );
  } catch {
    // Neither a timeout nor a failed manager is a plugin failure. Keep raw
    // diagnostics (which may contain profile details) out of the report.
    return null;
  }
}

export function apply(ctx) {
  const workDir = process.env.DSC_OUT_DIR;
  if (!workDir) return;
  const profileId = process.env.DSC_PROFILE_ID || null;
  const dshVersion = process.env.DSC_DSH_VERSION || null;
  const controller = new AbortController();
  const { signal } = controller;
  const write = (name, data) =>
    !signal.aborted && privateDiagnostic(path.join(workDir, name), data);
  if (!write("probe-applied.txt", { appliedAt: new Date().toISOString() }))
    return;
  async function sample() {
    if (signal.aborted) return;
    let services = [],
      manifests = [];
    try {
      const data = JSON.parse(
        fs.readFileSync(path.join(workDir, "services.json"), "utf8"),
      );
      if (!Array.isArray(data.services) || data.services.length > 10000)
        throw new Error("Invalid service list");
      services = data.services.filter(
        (s) => typeof s === "string" && s.length < 256,
      );
      manifests = Array.isArray(data.manifests) ? data.manifests : [];
    } catch {
      write("probe-report.json", {
        error: "Cannot read requested services",
        root: {},
        observationVersion: 1,
        profileId,
      });
      return;
    }
    const inventory =
      dshVersion === "0.3.0-rc.2"
        ? await readInventory(ctx, signal)
        : undefined;
    if (signal.aborted) return;
    // Capture raw labels and mapped observations together, with no await in
    // between. Only the production mapper receives the optional manager rows.
    const report = sampleServices(ctx, services, { profileId, dshVersion });
    report.sampleId = randomUUID();
    // Write labels first: readiness is the later probe-report.json write.
    write(
      "loader-labels.json",
      captureLoaderLabels(ctx, {
        sampleId: report.sampleId,
        profileId: report.profileId,
        dshVersion: report.dshVersion,
        probedAt: report.probedAt,
      }),
    );
    const entries = loaderObservations(ctx, manifests, inventory?.rows);
    report.entries = {
      plugins: entries.rows,
      note: !entries.available
        ? "Loader unavailable"
        : inventory === null
          ? "Plugin inventory unavailable"
          : null,
      unmapped: entries.unmapped,
    };
    report.probeVersion = 5;
    write("probe-report.json", report);
  }
  const timer = setTimeout(() => {
    void sample().catch(() =>
      write("probe-report.json", {
        error: "Cannot collect probe observations",
        root: {},
        observationVersion: 1,
        profileId,
        dshVersion,
      }),
    );
  }, 4000);
  timer.unref?.();
  ctx.effect?.(() => () => {
    clearTimeout(timer);
    controller.abort();
  });
}
