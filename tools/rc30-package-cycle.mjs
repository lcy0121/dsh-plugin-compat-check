#!/usr/bin/env node
/** Real upgrade, downgrade and removal on the same disposable DSH profile.
 * Compare the release candidate to the verified public v0.2.10 tarball. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { TOOL_VERSION } from "../lib/version.mjs";
import { CATALOG_REFERENCES } from "../lib/contracts.mjs";
import { assertUpgradePreview } from "../lib/upgrade-contract.mjs";
import { stageOwnedCandidate, verifiedArchive } from "./owned-candidate.mjs";
import { createOwnedLiveHost, poll } from "./owned-live-host.mjs";
import { ownedHostHeaders } from "./owned-host-session.mjs";
import {
  acceptanceCapabilities,
  readHostRuntime,
} from "./acceptance-target.mjs";

const release = "0.2.10",
  releaseSha =
    "093f32a6a33f8bddf5cc65a67d7a02223aeb4a14788898341d17fe7691d625e6";
const name = "dsh-plugin-compat-check",
  profileName = "cycle",
  rc3 = "0.3.0-rc.3",
  rc2 = "0.3.0-rc.2";
const hostVersion = process.env.DSC_ACCEPTANCE_DSH_VERSION;
assert(
  acceptanceCapabilities(hostVersion).fixedBusiness,
  "select the exact lifecycle host",
);
assert.notEqual(
  TOOL_VERSION,
  release,
  "upgrade requires a new candidate version",
);
assert(process.env.DSC_RC2_ARTIFACT, "explicit candidate tgz required");
assert.match(process.env.DSC_RC2_ARTIFACT_SHA256 ?? "", /^[a-f0-9]{64}$/);
const older = verifiedArchive(process.argv[2], releaseSha);
const owned = createOwnedLiveHost(),
  steps = [];
const read = (f) => JSON.parse(fs.readFileSync(f));
const receipt = {
  hostVersion,
  release,
  releaseSha,
  candidate: TOOL_VERSION,
  steps,
};
async function reader(host) {
  const headers = await ownedHostHeaders(host.url);
  return async (route) => {
    const response = await fetch(
      new URL("/plugin-compat-check/" + route, host.url),
      { headers, signal: AbortSignal.timeout(60000) },
    );
    assert.equal(response.status, 200);
    return response.json();
  };
}

// The checker itself has dynamic imports. Exercise baseline advancement in a
// second owned profile by loading the very same installed index by absolute
// path, outside the small directory being analysed. Never whitelist the tool.
async function checkSizeProfile(installed) {
  const profile = await owned.init("size");
  const nm = path.join(profile, "node_modules");
  const sample = path.join(nm, "dsc-control");
  fs.mkdirSync(sample, { recursive: true });
  fs.writeFileSync(
    path.join(sample, "package.json"),
    JSON.stringify({
      name: "dsc-control",
      version: "1.0.0",
      main: "index.js",
      dsh: {},
    }),
  );
  fs.writeFileSync(
    path.join(sample, "index.js"),
    "export function apply(ctx) { ctx.jobs.list(); }",
  );
  fs.appendFileSync(
    path.join(profile, "cordis.patch.yml"),
    "- insert:\n    - id: dsc-size-check\n      name: " +
      JSON.stringify(path.join(installed, "index.js")) +
      "\n",
  );
  const host = await owned.boot("size");
  try {
    assert(host.url, "size profile did not start");
    await poll(
      () => host.output.includes("HOST-HALF-ACTIVATED"),
      "size profile did not activate the installed plugin",
    );
    const get = await reader(host);
    const complete = await get("report?refresh=1");
    assert(complete.ok, complete.error);
    assert.equal(complete.report.toolVersion, TOOL_VERSION);
    assert.equal(fs.realpathSync(complete.nodeModules), fs.realpathSync(nm));
    assert.equal(complete.report.plugins["dsc-control"].version, "1.0.0");
    return await checkPartial(get, nm, complete);
  } finally {
    await owned.stop(host);
  }
}

// Exercise the installed host route, including its cache and durable baseline.
// The extra plugin is never enabled and appears only in our disposable tree.
async function checkPartial(get, nm, complete) {
  assert.equal(
    complete.report.extraction.scanComplete,
    true,
    "need a complete reference scan",
  );
  assert.equal(complete.baseline.wrote, true, complete.baseline.note);
  const dir = fs.mkdtempSync(path.join(nm, "dsc-size-"));
  const plugin = path.basename(dir).toLowerCase();
  const file = "large.js",
    limit = 2 * 1024 * 1024;
  try {
    fs.writeFileSync(path.join(dir, file), Buffer.alloc(limit + 1, 32));
    const baseline = fs.readFileSync(complete.baseline.file);
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: plugin, version: "1.0.0", main: file, dsh: {} }),
    );
    const partial = await get("report?refresh=1");
    assert(partial.ok, partial.error);
    assert.equal(partial.report.extraction.scanComplete, false);
    assert.equal(partial.report.plugins["dsc-control"].version, "1.0.0");
    const coverage = partial.report.plugins[plugin]?.coverage;
    assert.equal(coverage?.status, "limited");
    assert(
      coverage.limitations.some((message) =>
        [file, limit + 1, limit].every((value) =>
          message.includes(String(value)),
        ),
      ),
    );
    const cached = await get("report");
    assert(
      cached.ok &&
        cached.cache?.hit &&
        cached.computedAt === partial.computedAt,
    );
    assert.equal(partial.baseline.file, complete.baseline.file);
    assert.equal(partial.baseline.wrote, false);
    assert.deepEqual(fs.readFileSync(complete.baseline.file), baseline);
    return {
      partial: true,
      cacheHit: true,
      baselineUnchanged: true,
      oversizedBytes: limit + 1,
      limit,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
try {
  const cli = (...args) =>
    owned.exec("dsh", ["plugin", "--profile", profileName, ...args]);
  assert.equal(
    (await owned.exec("dsh", ["--version"])).trim().split("\n").at(-1),
    hostVersion,
  );
  const driver = owned.bootDriver();
  receipt.carrier = driver.env.ELECTRON_RUN_AS_NODE ? "Desktop" : "npm";
  receipt.node = await readHostRuntime(hostVersion, driver, owned.exec);
  const profile = await owned.init(profileName);
  const candidate = await stageOwnedCandidate(owned);
  receipt.artifactSha256 = candidate.sha256;
  const previous = path.join(owned.root, "release.tgz");
  fs.writeFileSync(previous, older.bytes, { flag: "wx", mode: 0o600 });
  const dir = path.join(profile, "node_modules", name),
    pkg = path.join(profile, "package.json");
  async function activate(action, archive, version, sha) {
    verifiedArchive(archive, sha);
    await cli("add", "file:" + archive);
    const installed = read(path.join(dir, "package.json"));
    assert.equal(installed.name, name);
    assert.equal(installed.version, version);
    assert.equal(
      read(pkg).dsh.profile.bundles.filter((b) => b === name).length,
      1,
    );
    const host = await owned.boot(profileName);
    try {
      assert.ok(host.url, "fixture host did not start");
      await poll(
        () =>
          [
            "HOST-HALF-ACTIVATED",
            "D1 tool registered: compat_check",
            "SKILL registered: " + name,
          ].every((s) => host.output.includes(s)),
        action + " did not activate",
      );
      const step = { action, version, activated: true };
      const get = await reader(host);
      const data = await get("report?refresh=1");
      assert(data.ok, data.error);
      assert.equal(data.report.toolVersion, version);
      assert.equal(data.report.dshVersion, hostVersion);
      // The public 0.2.10 package predates DSH 0.4.0-rc.2.
      assert.equal(
        data.report.catalog.verified,
        version === TOOL_VERSION ||
          [
            "0.2.2-rc.5",
            rc2,
            rc3,
            "0.3.0-rc.4",
            "0.3.0-rc.5",
            "0.4.0-rc.1",
          ].includes(hostVersion),
      );
      step.verified = data.report.catalog.verified;
      if (version === TOOL_VERSION) {
        assert.equal(data.report.catalog.targetVersion, hostVersion);
        assert.equal(
          data.report.catalog.sha256,
          CATALOG_REFERENCES.find((c) => c.version === hostVersion).sha256,
        );
        step.catalog = data.report.catalog.sha256;
        const target =
          hostVersion === "0.4.0-rc.2"
            ? "0.4.0-rc.1"
            : hostVersion === "0.4.0-rc.1"
              ? "0.4.0-rc.2"
              : hostVersion === rc2
                ? rc3
                : hostVersion === "0.3.0-rc.5"
                  ? "0.4.0-rc.1"
                  : hostVersion === "0.3.0-rc.4"
                    ? "0.3.0-rc.5"
                    : rc2;
        const preview = await get(
          "upgrade-preview?currentVersion=" +
            hostVersion +
            "&targetVersion=" +
            target,
        );
        assertUpgradePreview(preview);
        assert.equal(preview.status, "compared", preview.error);
        assert.equal(preview.currentVersion, hostVersion);
        assert.equal(preview.targetVersion, target);
        assert.equal(preview.currentReport.plugins[name].version, version);
        assert.equal(preview.targetReport.plugins[name].version, version);
        step.preview = {
          target,
          artifactSha256: preview.artifact.sha256,
          exitCode: preview.exitCode,
        };
        const unknown = await get("upgrade-preview?targetVersion=0.3.0-rc.1");
        assertUpgradePreview(unknown);
        assert.equal(unknown.status, "unsupported-version");
        assert.equal(unknown.exitCode, 3);
        step.unsupported = unknown.exitCode;
        step.selfScanComplete = data.report.extraction.scanComplete;
        if (!step.selfScanComplete) assert.equal(data.baseline.wrote, false);
      }
      steps.push(step);
    } finally {
      await owned.stop(host);
    }
  }
  await activate("install", previous, release, releaseSha);
  await activate("upgrade", candidate.file, TOOL_VERSION, candidate.sha256);
  receipt.largeSource = await checkSizeProfile(dir);
  await activate("rollback", previous, release, releaseSha);
  await cli("remove", name);
  const after = read(pkg);
  assert(!after.dsh.profile.bundles.includes(name));
  assert(!Object.hasOwn(after.dependencies ?? {}, name));
  assert(!fs.existsSync(dir));
  steps.push({ action: "remove", removed: true });
  verifiedArchive(process.env.DSC_RC2_ARTIFACT, receipt.artifactSha256);
  verifiedArchive(process.argv[2], releaseSha);
} finally {
  await owned.cleanup();
}
assert(!fs.existsSync(owned.root));
console.log(JSON.stringify({ ...receipt, cleaned: true, ok: true }, null, 2));
