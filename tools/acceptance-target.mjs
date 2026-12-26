import semver from "semver";
import { CATALOG_REFERENCES } from "../lib/contracts.mjs";
import { registryHosts } from "./owned-tool-invocation.mjs";

// Capabilities are reviewed independently of catalogue registration.
const hostModes = Object.freeze({
  "0.2.0-rc.2": "skip",
  "0.2.1-rc.2": "declarations",
  "0.2.1-rc.3": "ui",
  "0.2.1-rc.5": "candidate",
  "0.2.2-rc.1": "node24",
  "0.2.2-rc.2": "modern",
  "0.2.2-rc.3": "modern",
  "0.2.2-rc.5": "modern",
  ...Object.fromEntries(registryHosts.map((version) => [version, "registry"])),
});

export function acceptanceCapabilities(version) {
  const mode = Object.hasOwn(hostModes, version) ? hostModes[version] : null;
  const registry = mode === "registry";
  const modern = registry || mode === "modern";
  const node24 = modern || mode === "node24";
  const candidate = node24 || mode === "candidate";
  return {
    dsh: version,
    fullUI: candidate || mode === "ui",
    candidate,
    node24,
    modern,
    registry,
    chatImport: version === "0.2.2-rc.3",
    liveshareWorker: version === "0.2.2-rc.5",
    fixedBusiness: registry || version === "0.2.2-rc.5",
  };
}

export function linuxAcceptanceMatrix(event, ref) {
  const rows = CATALOG_REFERENCES.map(({ version }) => {
    if (!Object.hasOwn(hostModes, version))
      throw Error("Missing reviewed host acceptance target: " + version);
    return acceptanceCapabilities(version);
  });
  if (
    event === "push" &&
    ref?.startsWith("refs/heads/") &&
    ref !== "refs/heads/main"
  ) {
    const latest = rows.find(({ dsh }) => dsh === "0.3.0-rc.5");
    if (!latest) throw Error("Missing development host");
    return { include: [latest] };
  }
  return { include: rows };
}

/** Explicit targets fail closed; legacy auto mode retains its documented skip. */
export const LIVE_VERSIONS = Object.freeze(
  Object.keys(hostModes).filter((version) => hostModes[version] !== "skip"),
);
export const extendedAcceptance = (version) =>
  acceptanceCapabilities(version).fullUI;
export function uiAcceptanceVersion(requested = "0.2.1-rc.3") {
  if (!extendedAcceptance(requested))
    throw Error("Full UI acceptance requires a reviewed exact target");
  return requested;
}
export function acceptanceTarget(actual, requested) {
  if (requested !== undefined) {
    if (!LIVE_VERSIONS.includes(requested) && requested !== "0.2.0-rc.2")
      throw Error("Acceptance requires a reviewed exact target");
    if (actual !== requested)
      throw Error(
        `Acceptance runtime mismatch: requested ${requested}, actual ${actual}`,
      );
  }
  return LIVE_VERSIONS.includes(actual);
}

/** Explicit rc.3 requests cannot claim full acceptance without an actual browser. */
export function assertBrowserAcceptance(requested, required, available) {
  if ((required || extendedAcceptance(requested)) && !available)
    throw Error("Required real browser UI acceptance was not performed");
}

export function assertHostRuntime(
  hostVersion,
  nodeVersion = process.versions.node,
) {
  if (!semver.valid(nodeVersion)) throw Error("Invalid host runtime version");
  const range = "^24.22.3 || >=26.13.1";
  if (
    semver.valid(hostVersion) &&
    semver.gte(hostVersion, "0.2.3-alpha.2") &&
    !semver.satisfies(nodeVersion, range)
  )
    throw Error(
      `DSH ${hostVersion} requires Node ${range} for host acceptance`,
    );
  if (
    semver.valid(hostVersion) &&
    semver.gte(hostVersion, "0.2.2-rc.1") &&
    !semver.gte(nodeVersion, "24.9.0")
  )
    throw Error("DSH 0.2.2 requires Node >=24.9.0 for host acceptance");
  return true;
}

export async function readHostRuntime(hostVersion, driver, run) {
  const value = String(
    await run(
      driver.command,
      [...(driver.args || []), "-p", "process.versions.node"],
      20000,
      driver.env,
    ),
  )
    .trim()
    .split("\n")
    .at(-1);
  assertHostRuntime(hostVersion, value);
  return value;
}
