import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  writePackageFixture,
  fixtureCatalog as catalog,
} from "./fixture-utils.mjs";
import { bundleSelection } from "../lib/bundle-selection.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { reportIdentity } from "../lib/report-identity.mjs";
import { assertUpgradePreview } from "../lib/upgrade-contract.mjs";
import { runUpgradePreview } from "../lib/upgrade-preview.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
import { buildDependencyGraph } from "../lib/dependency-graph.mjs";
import {
  pluginInventory,
  loaderObservations,
} from "../plugin/lib/host-resources.js";

const next = "0.3.0-rc.3",
  previous = "0.2.2-rc.5";

async function preview(nm, currentVersion = previous, targetVersion = next) {
  const result = await runUpgradePreview({ nm, currentVersion, targetVersion });
  assert.equal(result.status, "compared", result.error);
  return result;
}

function linkDirectory(source, link) {
  fs.symlinkSync(
    source,
    link,
    process.platform === "win32" ? "junction" : "dir",
  );
}

function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-packages-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const nm = path.join(dir, "node_modules");
  const profile = (bundles, dependencies = {}) =>
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        dsh: { profile: { bundles } },
        dependencies,
        privateSetting: "do-not-copy",
      }),
    );
  profile(["first", "second"]);
  const make = (base, major) =>
    writePackageFixture(
      path.join(base, "shared"),
      { name: "shared", version: major + ".0.0", main: "index.js", dsh: {} },
      'throw Error("do not execute");export function apply(ctx){ctx.jobs.method' +
        major +
        "()}",
    );
  make(nm, 1);
  function layer(
    owner,
    major,
    kind,
    patch = "- insert:\n    - name: shared\n",
  ) {
    const root = path.join(nm, owner);
    writePackageFixture(
      root,
      {
        name: owner,
        version: "1.0.0",
        main: "index.js",
        [kind]: { shared: "*" },
        dsh: { bundle: { patch: "cordis.patch.yml" } },
      },
      "",
      patch,
    );
    make(path.join(root, "node_modules"), major);
  }
  layer("first", 2, "optionalDependencies");
  layer("second", 3, "dependencies");
  const scan = (dshVersion = next, modules = nm) =>
    extractWithProvenance(modules, { catalog, dshVersion });
  return { dir, nm, profile, layer, scan };
}

test("first inserting owner selects its dependency even when the top-level copy differs", async (t) => {
  const { scan, nm, profile } = sample(t);
  const identity = () =>
    reportIdentity({ nodeModules: nm, context: { dshVersion: next } });
  const before = await identity();
  const selected = scan().report.perPlugin.shared;
  assert.deepEqual(selected.calls.jobs, ["method2"]);
  assert.deepEqual(selected.packageSelection, {
    owner: "first",
    relative: "first/node_modules/shared",
    version: "2.0.0",
  });
  for (const version of [
    "0.3.0-rc.4",
    "0.3.0-rc.5",
    "0.4.0-rc.1",
    "0.4.0-rc.2",
  ]) {
    const copy = scan(version).report.perPlugin.shared;
    assert.deepEqual(copy.packageSelection, selected.packageSelection);
    assert.deepEqual(copy.calls.jobs, ["method2"]);
  }
  for (const version of [previous, "0.3.0-rc.1", "0.3.0-rc.6", "0.4.0-rc.3"]) {
    const p = scan(version).report.perPlugin.shared;
    assert.equal(p.version, "1.0.0");
    assert.equal(p.packageSelection, undefined);
  }
  profile(["second", "first"]);
  for (const version of [
    next,
    "0.3.0-rc.4",
    "0.3.0-rc.5",
    "0.4.0-rc.1",
    "0.4.0-rc.2",
  ]) {
    const copy = scan(version).report.perPlugin.shared;
    assert.equal(copy.packageSelection.relative, "second/node_modules/shared");
    assert.deepEqual(copy.calls.jobs, ["method3"]);
  }
  assert.notEqual(before.digest, (await identity()).digest);
  profile([]);
  assert.deepEqual(scan().report.perPlugin.shared.calls.jobs, ["method1"]);
});

test("group and preset ownership includes disabled rows, excludes peer and dev dependencies and respects profile fallback", (t) => {
  const { layer, scan, nm } = sample(t);
  for (const type of ["peerDependencies", "devDependencies"]) {
    layer("first", 2, type);
    assert.equal(scan().report.perPlugin.shared.version, "3.0.0");
  }
  layer("first", 2, "dependencies", "- insert:\n  - name: unrelated\n");
  assert.equal(scan().report.perPlugin.shared.version, "3.0.0");
  for (const patch of [
    "- insert:\n  - name: cordis:group\n    group: true\n    config:\n      - name: shared/subpath\n        disabled: true\n",
    "- insert:\n  - name: preset\n    config:\n      plugins:\n        - name: shared\n",
  ]) {
    layer("first", 2, "dependencies", patch);
    assert.equal(scan().report.perPlugin.shared.version, "2.0.0");
  }
  fs.rmSync(path.join(nm, "first/node_modules/shared"), { recursive: true });
  assert.equal(
    scan().report.perPlugin.shared.packageSelection.relative,
    "shared",
  );
  fs.rmSync(path.join(nm, "shared"), { recursive: true });
  assert.equal(scan().report.scanComplete, false);
  assert.equal(scan().report.perPlugin.shared, undefined);
});
test("an unreadable selected package does not lend its name to another copy", async (t) => {
  const { scan, layer, nm } = sample(t);
  layer("first", 2, "dependencies", "- insert: {not: a-list}\n");
  const report = scan().report;
  assert.equal(report.scanComplete, false);
  assert.equal(report.perPlugin.shared.packageSelection.uncertain, true);
  assert.deepEqual(report.perPlugin.shared.callSites, []);
  const verdict = buildVerdicts({
    report,
    catalog,
    rules: {},
    dshVersion: next,
  });
  assert.equal(verdict.plugins.shared.verdict, "unknown");
  const result = await preview(nm);
  assert.equal(result.targetReport.plugins.shared.verdict, "unknown");
  assert.doesNotMatch(JSON.stringify(result), /do-not-copy/);
});

test("loader, manager, graph and verdict must agree on the selected version and path", async (t) => {
  const { scan } = sample(t),
    extraction = scan(),
    { report } = extraction;
  const opts = { name: "shared" },
    entry = {
      id: "nested:actual",
      options: opts,
      fiber: { state: 3 },
      disabled: false,
    };
  const ctx = { loader: { entries: () => [entry] } };
  for (const [version, file, match] of [
    ["2.0.0", "first/node_modules/shared", true],
    ["1.0.0", "first/node_modules/shared", false],
    ["2.0.0", "shared", false],
    [undefined, undefined, false],
  ]) {
    const inventory = await pluginInventory({
      listPlugins: () => [
        {
          entryId: entry.id,
          moduleName: "shared",
          packagePath: file,
          packageVersion: version,
        },
      ],
      list() {
        throw Error("legacy listing");
      },
    });
    assert.deepEqual(inventory.items, []);
    const { rows } = loaderObservations(ctx, report.manifests, inventory.rows);
    const verdict = buildVerdicts({
      report,
      entryStates: rows,
      catalog,
      rules: {},
      dshVersion: next,
    });
    assert.equal(
      verdict.plugins.shared.findings.some((f) => f.impactBasis === "measured"),
      match,
    );
    const graph = buildDependencyGraph({ extraction, verdict, entries: rows });
    const node = graph.nodes.find(
      (n) => n.name === "shared" && n.kind === "plugin",
    );
    assert.equal(node.entries.length, match ? 1 : 0);
  }
  const conflict = await pluginInventory({
    listPlugins: () => [{ entryId: entry.id, moduleName: "first" }],
  });
  assert.equal(
    loaderObservations(ctx, report.manifests, conflict.rows).rows.length,
    0,
  );
  assert.deepEqual(
    (
      await pluginInventory({
        list: () => [{ id: "legacy", packageName: "shared" }],
      })
    ).items,
    [{ id: "legacy", packageName: "shared", label: null }],
  );
});

test("preview freezes the order once and evaluates both package selections independently", async (t) => {
  const { nm } = sample(t);
  const artifacts = [];
  for (const [currentVersion, targetVersion] of [
    [previous, next],
    [next, previous],
    [next, "0.3.0-rc.2"],
    ["0.3.0-rc.2", next],
  ]) {
    const result = await preview(nm, currentVersion, targetVersion);
    for (const row of [result.currentReport, result.targetReport])
      assert.equal(
        row.plugins.shared.version,
        row.dshVersion !== previous ? "2.0.0" : "1.0.0",
      );
    assert.equal(
      result.limitations.some((note) =>
        note.includes("first/node_modules/shared@2.0.0"),
      ),
      [currentVersion, targetVersion].includes(previous),
    );
    artifacts.push(result.artifact.sha256);
    const forged = structuredClone(result);
    forged.artifact.bundleRows[0].version = "8.0.0";
    assert.throws(() => assertUpgradePreview(forged), /same-input/);
  }
  assert.equal(artifacts[0], artifacts[1]);
  assert.equal(artifacts[2], artifacts[3]);
});

test("retirement of the CUA bundle is distinct from the standalone CUA MCP package", (t) => {
  const { nm, profile } = sample(t);
  const removed = "@deepseek-ai/dsh-cua-bundle";
  profile([removed], { [removed]: "*" });
  const diagnostics = () =>
    bundleSelection(nm, next).diagnostics.map((d) => d.kind);
  assert.deepEqual(diagnostics(), ["retired-cua-selected"]);
  assert.deepEqual(bundleSelection(nm, previous).diagnostics, []);
  profile([], { [removed]: "*" });
  assert.deepEqual(diagnostics(), ["retired-cua-installed"]);
  profile([], { "@deepseek-ai/dsh-cua-mcp": "*" });
  assert.deepEqual(diagnostics(), []);
});

test("a linked pnpm owner binds its store sibling in both preview directions and observes source-only changes", async (t) => {
  const { nm, profile, scan } = sample(t);
  profile(["first"]);
  const store = path.join(nm, ".pnpm", "first@1.0.0", "node_modules");
  const owner = path.join(store, "first");
  fs.mkdirSync(store, { recursive: true });
  fs.renameSync(path.join(nm, "first"), owner);
  fs.renameSync(
    path.join(owner, "node_modules", "shared"),
    path.join(store, "shared"),
  );
  linkDirectory(owner, path.join(nm, "first"));
  const selection = {
    owner: "first",
    relative: ".pnpm/first@1.0.0/node_modules/shared",
    version: "2.0.0",
  };
  const identity = () =>
    reportIdentity({ nodeModules: nm, context: { dshVersion: next } });
  const before = await identity();
  assert.deepEqual(scan().report.perPlugin.shared.packageSelection, selection);
  const forward = await preview(nm);
  const reverse = await preview(nm, next, previous);
  for (const report of [forward.targetReport, reverse.currentReport]) {
    assert.deepEqual(report.plugins.shared.packageSelection, selection);
    assert.equal(report.plugins.shared.version, "2.0.0");
  }
  for (const report of [forward.currentReport, reverse.targetReport]) {
    assert.equal(report.plugins.shared.packageSelection, undefined);
    assert.equal(report.plugins.shared.version, "1.0.0");
  }
  assert.equal(forward.artifact.sha256, reverse.artifact.sha256);
  fs.writeFileSync(
    path.join(store, "shared", "index.js"),
    "export function apply(ctx){ctx.jobs.list()}",
  );
  assert.notEqual(before.digest, (await identity()).digest);
  const changed = await preview(nm);
  assert.notEqual(forward.artifact.sha256, changed.artifact.sha256);
  assert.deepEqual(
    changed.targetReport.plugins.shared.packageSelection,
    selection,
  );
  assert.ok(
    changed.targetReport.plugins.shared.checked.some(
      (row) => row.service === "jobs" && row.method === "list",
    ),
  );
});

test("CUA installation diagnostics survive a frozen input with absent or empty profile bundles", async (t) => {
  const { nm, profile, scan } = sample(t);
  const expected = [{ kind: "retired-cua-installed", file: "package.json" }];
  for (const bundles of [undefined, []]) {
    profile(bundles, { "@deepseek-ai/dsh-cua-bundle": "*" });
    assert.deepEqual(scan().report.diagnostics, expected);
    const result = await preview(nm);
    assert.deepEqual(result.currentReport.extraction.diagnostics, []);
    assert.deepEqual(result.targetReport.extraction.diagnostics, expected);
  }
});

test("legacy-only previews ignore an oversized unrelated profile manifest", async (t) => {
  const { dir, nm } = sample(t);
  const legacy = () => preview(nm, "0.2.2-rc.3", previous);
  const before = await legacy();
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ data: "A".repeat(65537) }),
  );
  const after = await legacy();
  assert.equal(before.artifact.sha256, after.artifact.sha256);
  assert.equal(after.targetReport.plugins.shared.version, "1.0.0");
});

test("a top-level alias conflicting with a selected package remains unknown without a fabricated declaration error", async (t) => {
  const { nm, scan } = sample(t);
  fs.renameSync(path.join(nm, "shared"), path.join(nm, "alias"));
  const ambiguous = { owner: "first", uncertain: true };
  assert.deepEqual(scan().report.perPlugin.shared.packageSelection, ambiguous);
  const result = await preview(nm);
  assert.equal(result.currentReport.plugins.shared.version, "1.0.0");
  const plugin = result.targetReport.plugins.shared;
  assert.deepEqual(plugin.packageSelection, ambiguous);
  assert.equal(plugin.version, null);
  assert.equal(plugin.verdict, "unknown");
  assert.equal(
    plugin.findings.some(
      (finding) => finding.category === "declared-incompatible",
    ),
    false,
  );
  assert.deepEqual(result.artifact.bundleRows, [
    { name: "shared", ...ambiguous },
  ]);
});

test("profiles sharing one physical node_modules use their own bundle order for scans, previews and cache keys", async (t) => {
  const { dir, nm, scan } = sample(t);
  const other = path.join(dir, "other");
  fs.mkdirSync(other);
  const linked = path.join(other, "node_modules");
  linkDirectory(nm, linked);
  const setBundles = (bundles) =>
    fs.writeFileSync(
      path.join(other, "package.json"),
      JSON.stringify({ dsh: { profile: { bundles } } }),
    );
  const identity = () =>
    reportIdentity({
      nodeModules: fs.realpathSync(nm),
      context: { dshVersion: next, observationProfile: linked },
    });
  setBundles(["second"]);
  const before = await identity();
  assert.equal(scan().report.perPlugin.shared.version, "2.0.0");
  assert.equal(scan(next, linked).report.perPlugin.shared.version, "3.0.0");
  const previewBefore = await preview(linked);
  assert.equal(previewBefore.targetReport.plugins.shared.version, "3.0.0");
  setBundles([]);
  assert.notEqual(before.digest, (await identity()).digest);
  assert.equal(scan(next, linked).report.perPlugin.shared.version, "1.0.0");
  const previewAfter = await preview(linked);
  assert.equal(previewAfter.targetReport.plugins.shared.version, "1.0.0");
  assert.notEqual(previewBefore.artifact.sha256, previewAfter.artifact.sha256);
  const alias = path.join(other, "active-modules");
  linkDirectory(nm, alias);
  assert.equal(scan(next, alias).report.perPlugin.shared.version, "2.0.0");
});

test("an inserted package subpath contributes the selected export's actual calls to scan and preview", async (t) => {
  const { nm, profile, layer, scan } = sample(t);
  profile(["first"]);
  layer("first", 2, "dependencies", "- insert: [{name: shared/alt}]\n");
  const selected = path.join(nm, "first", "node_modules", "shared");
  const manifest = path.join(selected, "package.json");
  fs.writeFileSync(
    manifest,
    JSON.stringify({
      ...JSON.parse(fs.readFileSync(manifest, "utf8")),
      exports: { ".": "./index.js", "./alt": "./alt.js" },
    }),
  );
  fs.writeFileSync(
    path.join(selected, "alt.js"),
    "export function apply(ctx){ctx.jobs.list()}",
  );
  const { first, shared: scanned } = scan().report.perPlugin;
  assert.equal(scanned.version, "2.0.0");
  assert.deepEqual(scanned.entryFiles, ["alt.js"]);
  assert.equal(
    first.diagnostics.some(
      (item) => item.kind === "patch-resolution-uncertain",
    ),
    false,
  );
  const isList = (row) => row.service === "jobs" && row.method === "list";
  assert.ok(
    scanned.callSites.some((row) => isList(row) && row.file === "alt.js"),
  );
  const result = await preview(nm);
  assert.equal(result.currentReport.plugins.shared.checked.some(isList), false);
  assert.ok(result.targetReport.plugins.shared.checked.some(isList));
  profile(["first", "second"]);
  const both = scan().report.perPlugin.shared;
  assert.deepEqual([...both.entryFiles].sort(), ["alt.js", "index.js"]);
  assert.deepEqual([...both.calls.jobs].sort(), ["list", "method2"]);
});

test("owner fallback never attributes either nested copy to the bundle itself", async (t) => {
  const { nm, scan } = sample(t);
  fs.writeFileSync(
    path.join(nm, "second/node_modules/shared/index.js"),
    "export function apply(ctx){ctx.sessionProjections.register({stateVersion:'bad'})}",
  );
  const { perPlugin } = scan().report;
  assert.deepEqual(perPlugin.shared.calls.jobs, ["method2"]);
  const result = await preview(nm);
  for (const owner of ["first", "second"]) {
    assert.deepEqual(perPlugin[owner].callSites, [], owner);
    const plugin = result.targetReport.plugins[owner];
    assert.equal(
      plugin.findings.some((f) => f.category === "api-argument-invalid"),
      false,
      owner,
    );
    assert.equal(
      plugin.checked.some((row) => row.method === "method2"),
      false,
      owner,
    );
  }
});

test("automatic client discovery stays outside dependencies and their links while following explicit imports", (t) => {
  const { nm, layer, scan } = sample(t);
  layer(
    "first",
    2,
    "dependencies",
    "- insert: [{name: './index.js'}, {name: shared}]\n",
  );
  const root = path.join(nm, "first");
  const dependency = path.join(root, "node_modules/vendor");
  fs.mkdirSync(dependency);
  fs.writeFileSync(
    path.join(root, "index.js"),
    "import './node_modules/vendor/imported.js'",
  );
  fs.writeFileSync(
    path.join(dependency, "imported.js"),
    "export function apply(ctx){ctx.jobs.explicit()}",
  );
  fs.writeFileSync(
    path.join(dependency, "client.js"),
    "export function apply(ctx){ctx.jobs.foreign()}",
  );
  fs.writeFileSync(
    path.join(root, "client-own.js"),
    "export function apply(ctx){ctx.jobs.own()}",
  );
  linkDirectory(dependency, path.join(root, "linked"));
  const { first } = scan().report.perPlugin;
  assert.deepEqual(first.files["client-extra"], ["client-own.js"]);
  assert.ok(
    first.files["host-entry"].includes("node_modules/vendor/imported.js"),
  );
  assert.deepEqual(first.calls.jobs, ["explicit", "own"]);
});

test("a selected row uses its own patch only when the exact same directory is also a profile layer", async (t) => {
  const { nm, profile, scan } = sample(t);
  const nested = path.join(nm, "first/node_modules/shared");
  for (const [root, version] of [
    [nested, "2.0.0"],
    [path.join(nm, "shared"), "1.0.0"],
  ]) {
    writePackageFixture(
      root,
      {
        name: "shared",
        version,
        main: "index.js",
        dsh: { bundle: { patch: "cordis.patch.yml" } },
      },
      "export function apply(ctx){ctx.jobs.list()}",
      "- insert: [{name: './layer.js'}, {name: '@deepseek-ai/dsh-agent-loop', config: {agents: []}}]\n",
    );
    fs.writeFileSync(
      path.join(root, "layer.js"),
      "export function apply(ctx){ctx.sessionProjections.register({stateVersion:'bad'})}",
    );
  }
  const check = async (version, isLayer) => {
    const { shared } = scan().report.perPlugin;
    assert.equal(shared.version, version);
    assert.deepEqual(
      [...shared.entryFiles].sort(),
      isLayer ? ["index.js", "layer.js"] : ["index.js"],
    );
    assert.equal(
      (shared.semanticSites ?? []).some(
        (s) => s.config === "agent-loop.agents",
      ),
      isLayer,
    );
    const { targetReport } = await preview(nm);
    assert.equal(targetReport.plugins.shared.version, version);
    assert.equal(
      targetReport.plugins.shared.findings.some(
        (f) => f.category === "api-argument-invalid",
      ),
      isLayer,
    );
  };
  profile(["first"]);
  await check("2.0.0", false);
  // Different roots carrying the same package name cannot share one report.
  profile(["first", "shared"]);
  const { report } = scan();
  const collision = report.perPlugin.shared;
  assert.equal(collision.packageSelection.uncertain, true);
  assert.equal(collision.version, null);
  assert.deepEqual(collision.callSites, []);
  const ordinary = buildVerdicts({
    report,
    catalog,
    rules: {},
    dshVersion: next,
  });
  for (const plugin of [
    ordinary.plugins.shared,
    (await preview(nm)).targetReport.plugins.shared,
  ]) {
    assert.equal(plugin.verdict, "unknown");
    assert.equal(plugin.packageSelection.uncertain, true);
    assert.equal(plugin.coverage.status, "limited");
    assert.ok(plugin.coverage.limitations.length > 0);
    assert.deepEqual(plugin.findings, []);
  }
  fs.rmSync(nested, { recursive: true });
  await check("1.0.0", true);
});

test("an admitted layer with only its own disabled row does not activate the package entry", async (t) => {
  const { nm, profile, layer, scan } = sample(t);
  profile(["first"]);
  for (const disabled of [true, false]) {
    layer(
      "first",
      2,
      "dependencies",
      "- insert: [{id: self, name: first, disabled: " + disabled + "}]\n",
    );
    fs.writeFileSync(
      path.join(nm, "first/index.js"),
      "export function apply(ctx){ctx.sessionProjections.register({stateVersion:'bad'})}",
    );
    const { first } = scan().report.perPlugin;
    assert.equal(first.fallback, false);
    assert.deepEqual(first.entryFiles, disabled ? [] : ["index.js"]);
    assert.equal(first.callSites.length, disabled ? 0 : 1);
    const { targetReport } = await preview(nm);
    assert.equal(
      targetReport.plugins.first.findings.some(
        (f) => f.category === "api-argument-invalid",
      ),
      !disabled,
    );
  }
});

function addUnusedExport(nm) {
  const selected = path.join(nm, "first/node_modules/shared");
  const file = path.join(selected, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.exports = { ".": "./index.js", "./unused": "./unused.js" };
  fs.writeFileSync(file, JSON.stringify(pkg));
  fs.writeFileSync(
    path.join(selected, "unused.js"),
    "export function apply(ctx){ctx.sessionProjections.register({stateVersion:'bad'})}",
  );
}

test("disabled external rows keep binding priority without activating a disabled export", async (t) => {
  const { nm, profile, scan } = sample(t);
  addUnusedExport(nm);
  const disabled = "{id: extra, name: shared/unused, disabled: true}";
  const active = "- insert: [{id: extra, name: shared/unused}]\n";
  // The second layer always inserts the main row and declares shared@3.
  // Even a disabled first insertion determines which physical copy it gets.
  for (const [patch, usesExtra] of [
    ["- insert: [{name: shared}, " + disabled + "]\n", false],
    ["- insert: [" + disabled + "]\n", false],
    [active + "- id: extra\n  disabled: true\n", false],
    [active, true],
  ]) {
    fs.writeFileSync(path.join(nm, "first/cordis.patch.yml"), patch);
    const { shared } = scan().report.perPlugin;
    assert.equal(shared.packageSelection.owner, "first", patch);
    assert.equal(shared.version, "2.0.0", patch);
    assert.deepEqual(shared.calls.jobs, ["method2"], patch);
    assert.deepEqual(
      [...shared.entryFiles].sort(),
      usesExtra ? ["index.js", "unused.js"] : ["index.js"],
      patch,
    );
    const { targetReport } = await preview(nm);
    const plugin = targetReport.plugins.shared;
    assert.deepEqual(plugin.packageSelection, shared.packageSelection, patch);
    assert.equal(
      plugin.findings.some(
        (finding) => finding.category === "api-argument-invalid",
      ),
      usesExtra,
      patch,
    );
  }
  profile(["first"]);
  fs.writeFileSync(
    path.join(nm, "first/cordis.patch.yml"),
    "- insert: [" + disabled + "]\n",
  );
  const onlyDisabled = scan().report.perPlugin.shared;
  assert.equal(onlyDisabled.packageSelection.owner, "first");
  assert.equal(onlyDisabled.fallback, false);
  assert.deepEqual(onlyDisabled.entryFiles, []);
  assert.deepEqual(onlyDisabled.callSites, []);
  assert.deepEqual(
    (await preview(nm)).targetReport.plugins.shared.findings,
    [],
  );
});

test("later layers can disable and re-enable an external export without changing its selected copy", async (t) => {
  const { nm, scan } = sample(t);
  addUnusedExport(nm);
  for (const [initiallyDisabled, finallyDisabled, hasMain] of [
    [false, true, true],
    [true, false, true],
    [false, true, false],
  ]) {
    const enabled = !finallyDisabled;
    fs.writeFileSync(
      path.join(nm, "first/cordis.patch.yml"),
      "- insert: [{id: extra, name: shared/unused, disabled: " +
        initiallyDisabled +
        "}]\n",
    );
    fs.writeFileSync(
      path.join(nm, "second/cordis.patch.yml"),
      "- id: extra\n  disabled: " +
        finallyDisabled +
        "\n" +
        (hasMain ? "- insert: [{name: shared}]\n" : ""),
    );
    const { shared } = scan().report.perPlugin;
    assert.equal(shared.packageSelection.owner, "first");
    assert.equal(shared.version, "2.0.0");
    assert.equal(shared.fallback, false);
    assert.deepEqual([...shared.entryFiles].sort(), [
      ...(hasMain ? ["index.js"] : []),
      ...(enabled ? ["unused.js"] : []),
    ]);
    if (!hasMain) assert.deepEqual(shared.callSites, []);
    const { targetReport } = await preview(nm);
    const plugin = targetReport.plugins.shared;
    assert.deepEqual(plugin.packageSelection, shared.packageSelection);
    assert.equal(
      plugin.checked.some((r) => r.method === "method2"),
      hasMain,
    );
    assert.equal(
      plugin.findings.some((f) => f.category === "api-argument-invalid"),
      enabled,
    );
  }
});

test("a later self-only layer can disable an earlier layer's self row by id", async (t) => {
  const { nm, scan } = sample(t);
  for (const owner of ["first", "second"]) {
    writePackageFixture(
      path.join(nm, owner),
      {
        name: owner,
        version: "1.0.0",
        main: "index.js",
        dsh: { bundle: { patch: "cordis.patch.yml" } },
      },
      "export function apply(ctx){ctx.jobs." + owner + "()}",
      "- insert: [{id: " +
        owner +
        "-self, name: " +
        owner +
        "}]\n" +
        (owner === "second" ? "- id: first-self\n  disabled: true\n" : ""),
    );
  }
  const { first, second } = scan().report.perPlugin;
  assert.equal(first.fallback, false);
  assert.deepEqual(first.entryFiles, []);
  assert.deepEqual(first.callSites, []);
  assert.deepEqual(second.entryFiles, ["index.js"]);
  assert.deepEqual(second.calls.jobs, ["second"]);
  const { targetReport } = await preview(nm);
  assert.ok(
    !targetReport.plugins.first.checked.some((row) => row.method === "first"),
  );
  assert.ok(
    targetReport.plugins.second.checked.some((row) => row.method === "second"),
  );
});

test("same-named patch and module files retain their layer-specific relative directories", async (t) => {
  const { nm, scan } = sample(t);
  const paths = [
    ["first", "left"],
    ["second", "right"],
  ];
  for (const [owner, subdir] of paths) {
    const root = path.join(nm, owner);
    writePackageFixture(
      root,
      {
        name: owner,
        version: "1.0.0",
        main: "index.js",
        dsh: { bundle: { patch: subdir + "/cordis.patch.yml" } },
      },
      "export function apply(ctx){ctx.jobs.wrongRoot()}",
    );
    fs.mkdirSync(path.join(root, subdir));
    fs.writeFileSync(
      path.join(root, subdir, "cordis.patch.yml"),
      "- insert: [{id: " + owner + "-local, name: './entry.js'}]\n",
    );
    fs.writeFileSync(
      path.join(root, subdir, "entry.js"),
      "export function apply(ctx){ctx.jobs." + owner + "()}",
    );
  }
  const { perPlugin } = scan().report;
  const { targetReport } = await preview(nm);
  for (const [owner, subdir] of paths) {
    assert.deepEqual(perPlugin[owner].entryFiles, [subdir + "/entry.js"]);
    assert.deepEqual(perPlugin[owner].calls.jobs, [owner]);
    const calls = targetReport.plugins[owner].checked.filter(
      (row) => row.service === "jobs",
    );
    assert.deepEqual(
      calls.map((row) => row.method),
      [owner],
    );
  }
});

test("an undeclared subpath falls back to the profile without inventing an owner and follows a later binding", async (t) => {
  const { nm, profile, layer, scan } = sample(t);
  layer("first", 2, "peerDependencies", "- insert: [{name: 'shared/alt'}]\n");
  const addExport = (dir, method) => {
    const file = path.join(dir, "package.json");
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    pkg.exports = { ".": "./index.js", "./alt": "./alt.js" };
    fs.writeFileSync(file, JSON.stringify(pkg));
    fs.writeFileSync(
      path.join(dir, "alt.js"),
      "export function apply(ctx){ctx.jobs." + method + "()}",
    );
  };
  addExport(path.join(nm, "shared"), "profileExport");
  addExport(path.join(nm, "second/node_modules/shared"), "nestedExport");
  profile(["first"], { shared: "*" });
  const fallback = scan().report.perPlugin.shared;
  assert.equal(fallback.version, "1.0.0");
  assert.equal(fallback.packageSelection, undefined);
  assert.deepEqual(fallback.calls.jobs, ["profileExport"]);
  const { targetReport, artifact } = await preview(nm);
  const shared = targetReport.plugins.shared;
  assert.equal(shared.packageSelection, undefined);
  assert.ok(!artifact.bundleRows?.some((row) => row.name === "shared"));
  assert.ok(shared.checked.some((row) => row.method === "profileExport"));
  profile(["first", "second"], { shared: "*" });
  const bound = scan().report.perPlugin.shared;
  assert.equal(bound.packageSelection.owner, "second");
  assert.deepEqual(bound.calls.jobs, ["method3", "nestedExport"]);
  const reverse = await preview(nm, next, previous);
  assert.ok(
    reverse.currentReport.plugins.shared.checked.some(
      (row) => row.method === "nestedExport",
    ),
  );
});

test("WSL-only layers require Linux and WSL evidence, and malformed platform lists cannot bind", (t) => {
  const { nm } = sample(t);
  const file = path.join(nm, "first", "package.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  const platforms = (values) => {
    manifest.dsh.bundle.platforms = values;
    fs.writeFileSync(file, JSON.stringify(manifest));
  };
  const select = (platform, env = {}, osRelease = "6.1") =>
    bundleSelection(nm, next, { platform, env, osRelease });
  const owner = (result) => result.selected.get("shared").owner;
  platforms(["wsl"]);
  const linux = select("linux");
  assert.equal(owner(linux), "second");
  assert.deepEqual(linux.diagnostics, []);
  assert.equal(owner(select("darwin", { WSL_INTEROP: "/run/WSL" })), "second");
  for (const wsl of [
    select("linux", { WSL_DISTRO_NAME: "Ubuntu" }),
    select("linux", { WSL_INTEROP: "/run/WSL" }),
    select("linux", {}, "6.1-Microsoft-WSL2"),
  ]) {
    assert.equal(owner(wsl), "first");
    assert.notEqual(wsl.digest, linux.digest);
  }
  for (const invalid of [[], "linux", ["linux", "unknown-os"]]) {
    platforms(invalid);
    const result = select("linux");
    assert.equal(owner(result), "second");
    assert.deepEqual(result.diagnostics, [
      { kind: "bundle-resolution-uncertain", file: "first" },
    ]);
  }
});

test("cache identity counts a selected nested directory only once and still tracks its source", async (t) => {
  const { nm, profile } = sample(t);
  profile(["first"]);
  for (const name of ["second", "shared"]) {
    fs.rmSync(path.join(nm, name), { recursive: true });
  }
  // first, its four entries, node_modules/shared and that package's two files.
  const identity = (entries) =>
    reportIdentity({
      nodeModules: nm,
      context: { dshVersion: next },
      limits: { entries },
    });
  await assert.rejects(identity(7), /budget/i);
  const before = await identity(8);
  const file = path.join(nm, "first", "node_modules", "shared", "index.js");
  fs.appendFileSync(file, "\n// changed source");
  assert.notEqual(before.digest, (await identity(8)).digest);
});

test("a stale modern manager entry id cannot transfer a new module's failed state to the old plugin", async (t) => {
  const { profile, scan } = sample(t);
  profile([]);
  const { report } = scan();
  const entry = {
    id: "group:item",
    options: { name: "unrelated" },
    fiber: { state: 3 },
    disabled: false,
  };
  const ctx = { loader: { entries: () => [entry] } };
  const inventory = await pluginInventory({
    listPlugins: () => [{ entryId: entry.id, moduleName: "shared" }],
  });
  const observe = () =>
    loaderObservations(ctx, report.manifests, inventory.rows);
  const stale = observe();
  assert.deepEqual(stale.rows, []);
  assert.deepEqual(stale.unmapped, [entry.id]);
  const measured = (entryStates) =>
    buildVerdicts({
      report,
      entryStates,
      catalog,
      rules: {},
      dshVersion: next,
    }).plugins.shared.findings.some(
      (finding) =>
        finding.category === "host-entry-inactive" &&
        finding.impactBasis === "measured",
    );
  assert.equal(measured(stale.rows), false);
  entry.options.name = "shared";
  assert.equal(measured(observe().rows), true);
});
