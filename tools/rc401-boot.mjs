#!/usr/bin/env node
// Compare the static checker against a trusted 0.4.0 rc.1–2 app-boot, without loading fixture plugins.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bundleSelection } from "../lib/bundle-selection.mjs";
import { declaredSupport } from "../lib/declarations.mjs";

assert.equal(
  process.argv.length,
  3,
  "Usage: node tools/rc401-boot.mjs <trusted prefix>",
);
const host = path.resolve(process.argv[2]);
const req = createRequire(path.join(host, "package.json"));
const file = req.resolve("@deepseek-ai/dsh-app-boot");
assert.ok(
  file.startsWith(host + path.sep),
  "Unexpected app-boot outside selected prefix",
);
const boot = await import(pathToFileURL(file));
const version = boot.getDshRuntimeVersion();
assert(["0.4.0-rc.1", "0.4.0-rc.2"].includes(version));
if (process.env.DSC_ACCEPTANCE_DSH_VERSION)
  assert.equal(version, process.env.DSC_ACCEPTANCE_DSH_VERSION);

const peer = "@deepseek-ai/dsh";
const identity = { name: "dsc-probe", version: "1.0.0" };
const declarations = [
  {},
  ...["^0.4.0", ">=0.4.0-rc.1", "workspace:*", "", "not-a-range", false].map(
    (dsh) => ({ engines: { dsh } }),
  ),
  { engines: { dsh: "*" }, peerDependencies: { [peer]: 42 } },
  { engines: { dsh: "<0.4.0-0" }, peerDependencies: { [peer]: "*" } },
  ...[
    "workspace:^",
    "workspace:~",
    "workspace:*",
    "workspace:invalid",
    "^0.3.0",
    "*",
  ].map((range) => ({ peerDependencies: { [peer]: range } })),
  {
    peerDependencies: {
      [peer]: "*",
      [peer + "-tools"]: "^0.5.0",
      other: "^0.1.0",
    },
  },
  { peerDependencies: { other: 42 } },
  { engines: null },
  { peerDependencies: [] },
  { version: "", engines: { dsh: ">1" } },
];
for (const row of declarations) {
  const manifest = { ...identity, ...row };
  for (const granted of [version, "0.3.0-rc.5"]) {
    const exemptions = { "dsc-probe@1.0.0": [granted] };
    const local = declaredSupport(manifest, version, { exemptions });
    const evaluate = () =>
      boot.evaluatePluginCompatibility(manifest, exemptions);
    if (local?.invalid) {
      assert.throws(evaluate, /Plugin manifest/);
      continue;
    }
    const issue = evaluate();
    const expected = Object.fromEntries(
      (local?.rejected ?? []).map(({ source, name, range }) => [
        source === "engines.dsh" ? source : name,
        range,
      ]),
    );
    assert.deepEqual(issue?.requirements ?? {}, expected);
    if (issue) assert.equal(issue.exempted, local.exempted);
  }
}

const home = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "dsc-rc401-boot-")),
);
const dir = path.join(home, "profiles", "probe");
const nm = path.join(dir, "node_modules");
function write(base, fields) {
  fs.mkdirSync(base, { recursive: true });
  const anchor = path.join(base, "package.json");
  fs.writeFileSync(anchor, JSON.stringify({ ...identity, ...fields }));
  return anchor;
}
try {
  const installAnchor = write(path.join(home, "install"), {
    name: peer,
    version,
  });
  const names = ["dsc-optional", "dsc-direct", "dsc-peer"];
  const shared = "dsc-shared";
  write(path.join(nm, shared), { name: shared, dsh: {} });
  for (const [i, kind] of [
    "optionalDependencies",
    "dependencies",
    "peerDependencies",
  ].entries()) {
    const base = path.join(nm, names[i]);
    const number = i + 2 + ".0.0";
    write(base, {
      name: names[i],
      dsh: { bundle: { patch: "./cordis.patch.yml" } },
      [kind]: { [shared]: number },
    });
    write(path.join(base, "node_modules", shared), {
      name: shared,
      dsh: {},
      version: number,
    });
    fs.writeFileSync(
      path.join(base, "cordis.patch.yml"),
      "- insert:\n  - id: row-" + i + "\n    name: " + shared + "\n",
    );
  }
  const owners = [];
  for (const bundles of [names, [...names].reverse(), names.slice(-1)]) {
    write(dir, { dsh: { profile: { bundles } } });
    const profile = boot.loadProfileDirectory("dsh", dir, installAnchor);
    assert.deepEqual(profile.skippedBundles, []);
    const runtime = await boot.createRuntimeResolution({
      installAnchor,
      home,
      profile,
    });
    const local = bundleSelection(nm, version);
    assert.deepEqual(local.diagnostics, []);
    const first = runtime.bundlePlugins.find((item) => item.name === shared);
    const selected = local.selected.get(shared);
    const owner = first ? path.basename(first.bundleDir) : null;
    assert.equal(selected?.owner ?? null, owner);
    if (first)
      assert.equal(
        selected.root,
        path.join(first.bundleDir, "node_modules", shared),
      );
    else assert.deepEqual(local.profileRows.get(shared), [shared]);
    owners.push(owner);
  }
  assert.deepEqual(owners, [names[0], names[1], null]);
  console.log(
    JSON.stringify({
      version,
      declarations: declarations.length * 2,
      owners,
      ok: true,
    }),
  );
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
