#!/usr/bin/env node
/** Exercise shipped presets in real isolated profiles without a model turn. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { diffAgainstBaseline } from "../lib/baseline.mjs";
import {
  createOwnedLiveHost,
  poll,
  redactLiveUrl,
} from "./owned-live-host.mjs";
import { stageOwnedCandidate, verifiedArchive } from "./owned-candidate.mjs";
import { hostRuntimeDriver } from "./host-runtime-driver.mjs";
import {
  readHostRuntime,
  acceptanceCapabilities,
} from "./acceptance-target.mjs";
import { validateRegistry } from "./issue023-acceptance.mjs";

const rc2 = "0.3.0-rc.2",
  rc3 = "0.3.0-rc.3";
const fixture = fileURLToPath(
  new URL("./rc30-preset-fixture.mjs", import.meta.url),
);
const desktopPlatforms = ["darwin", "win32"];
const customPlugins = [
  {
    id: "tool-registry-native",
    name: "@deepseek-ai/dsh-tool-registry-native",
    config: { allow: ["compat_check"] },
  },
];

async function launch(owned, name, sdk, env, hostVersion, mode, disabled) {
  const cwd = owned.profilePath(name);
  const driver = hostRuntimeDriver({ env });
  const output = path.join(owned.root, name + "-" + mode + ".json");
  const rows = [];
  if (!sdk)
    rows.push(
      { id: "ui-settings-models", config: { credentialOnboarding: false } },
      { id: "desktop-product-telemetry", disabled: true },
      { id: "product-analytics", disabled: true },
    );
  if (disabled) rows.push({ id: "ui-cua", config: { enabled: false } });
  if (mode === "custom")
    rows.push({
      id: "preset-chat",
      config: { id: "chat", plugins: customPlugins },
    });
  rows.push({
    insert: [
      {
        id: "owned-preset-probe",
        name: fixture,
        config: { hostModule: driver.module, hostVersion, cwd, mode, output },
      },
    ],
  });
  fs.writeFileSync(path.join(cwd, "cordis.patch.yml"), stringify(rows));
  const child = owned.launch(name, env, sdk);
  let log = "",
    failure;
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (b) => {
      log = (log + b).slice(-5500);
    });
  child.on("error", (e) => {
    failure = e;
  });
  try {
    await poll(
      () => {
        if (failure) throw failure;
        if (fs.existsSync(output)) return true;
        assert(
          child.exitCode === null && !child.signalCode,
          "isolated host stopped",
        );
        return false;
      },
      "preset probe timed out",
      90000,
    );
    const row = JSON.parse(fs.readFileSync(output));
    assert(!row.error, row.error);
    assert.equal(row.hostVersion, hostVersion);
    assert.equal(row.mode, mode);
    return row;
  } catch (error) {
    throw Error(
      name +
        " " +
        mode +
        ": " +
        error.message +
        "\n" +
        redactLiveUrl(log).slice(-2300),
    );
  } finally {
    await owned.stop({ child });
  }
}

async function profileChecks(owned, candidate, hostVersion, name, previous) {
  const sdk = name === "sdk-preset";
  // "web" and "sdk-preset" are shipped profile names, so they cannot also
  // be targets for --from-default-profile. Keep scenario labels separate from
  // the private profile ids used by these disposable checks.
  const profile = name + "-rc30-check";
  const env = owned.env;
  const init = async (selected) => {
    await owned.exec(
      "dsh",
      [
        "--profile",
        profile,
        "--from-default-profile",
        sdk ? "sdk-preset" : "web",
        "--dump-config",
      ],
      30000,
      selected,
    );
    await owned.exec(
      "dsh",
      ["plugin", "--profile", profile, "add", "file:" + candidate.file],
      120000,
      selected,
    );
  };
  await init(env);
  const run = (mode, disabled = false) =>
    launch(owned, profile, sdk, env, hostVersion, mode, disabled);
  const normal = await run("default");
  validateRegistry(normal.registry, "registry", hostVersion);
  const result = { name, normal };
  if (!sdk && desktopPlatforms.includes(process.platform)) {
    result.disabled = await run("disabled", true);
    const diff = diffAgainstBaseline(normal.baseline, result.disabled.baseline);
    assert(diff.comparable, diff.reason);
    result.baselineDiff = diff;
  }
  result.custom = await run("custom");
  result.resumed = await run("resumed");
  if (previous && !sdk) {
    const upgradedName = "previous-config-rc30-check";
    await owned.exec(
      "dsh",
      [
        "--profile",
        upgradedName,
        "--from-default-profile",
        "web",
        "--dump-config",
      ],
      30000,
      previous,
    );
    await owned.exec(
      "dsh",
      ["plugin", "--profile", upgradedName, "add", "file:" + candidate.file],
      120000,
      previous,
    );
    const before = await launch(
      owned,
      upgradedName,
      false,
      previous,
      rc2,
      "seed",
      true,
    );
    const after = await launch(
      owned,
      upgradedName,
      false,
      env,
      hostVersion,
      "resumed",
      true,
    );
    result.upgraded = { before, after };
  }
  for (const row of [
    normal,
    result.disabled,
    result.resumed,
    result.upgraded?.after,
  ])
    if (row) delete row.baseline;
  return result;
}

export async function exercisePresets(hostVersion, previousBin) {
  assert(
    acceptanceCapabilities(hostVersion).registry,
    "select the exact registry host",
  );
  assert(process.env.DSC_RC2_ARTIFACT, "explicit candidate tgz required");
  assert.match(process.env.DSC_RC2_ARTIFACT_SHA256 ?? "", /^[a-f0-9]{64}$/);
  const owned = createOwnedLiveHost();
  const result = { hostVersion };
  try {
    const version = async (env) =>
      (await owned.exec("dsh", ["--version"], 30000, env))
        .trim()
        .split("\n")
        .at(-1);
    assert.equal(await version(owned.env), hostVersion);
    const driver = owned.bootDriver();
    const desktop = Boolean(driver.env.ELECTRON_RUN_AS_NODE);
    result.carrier = desktop ? "desktop" : "npm";
    result.node = await readHostRuntime(hostVersion, driver, owned.exec);
    const candidate = await stageOwnedCandidate(owned);
    result.artifactSha256 = candidate.sha256;
    let previous;
    if (previousBin) {
      assert([rc3, "0.3.0-rc.4", "0.3.0-rc.5"].includes(hostVersion));
      assert(path.isAbsolute(previousBin));
      previous = {
        ...owned.env,
        PATH: previousBin + path.delimiter + owned.env.PATH,
      };
      assert.equal(await version(previous), rc2);
    }
    result.profiles = [];
    for (const name of desktop ? ["desktop"] : ["web", "sdk-preset"])
      result.profiles.push(
        await profileChecks(owned, candidate, hostVersion, name, previous),
      );
    verifiedArchive(candidate.file, candidate.sha256);
    verifiedArchive(process.env.DSC_RC2_ARTIFACT, candidate.sha256);
  } finally {
    await owned.cleanup();
  }
  assert(!fs.existsSync(owned.root));
  return { ...result, cleaned: true, ok: true };
}
if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  console.log(
    JSON.stringify(
      await exercisePresets(
        process.env.DSC_ACCEPTANCE_DSH_VERSION,
        process.env.DSC_RC30_PREVIOUS_BIN,
      ),
      null,
      2,
    ),
  );
