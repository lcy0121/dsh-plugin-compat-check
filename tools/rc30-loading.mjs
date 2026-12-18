#!/usr/bin/env node
/** A disposable profile compares the generated patch, an executing fixture's
 * own URL, the manager and loader. The checker never imports inspected code. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  createOwnedLiveHost,
  poll,
  redactLiveUrl,
} from "./owned-live-host.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { matchesLoadedPackage } from "../lib/dependency-graph.mjs";
import { bundleSelection } from "../lib/bundle-selection.mjs";
import { pluginInventory } from "../plugin/lib/host-resources.js";
import { acceptanceCapabilities } from "./acceptance-target.mjs";

const version = process.env.DSC_ACCEPTANCE_DSH_VERSION;
assert(
  acceptanceCapabilities(version).registry,
  "select the exact registry host",
);
const owned = createOwnedLiveHost();
const read = (file) => JSON.parse(fs.readFileSync(file));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const retired = "@deepseek-ai/dsh-cua-bundle";
const shared = "@dsc-check/shared",
  fallback = "@dsc-check/fallback";
function fixture(
  dir,
  name,
  number,
  extra = {},
  source = "export function apply() {}",
) {
  fs.mkdirSync(dir, { recursive: true });
  write(path.join(dir, "package.json"), {
    name,
    version: number + ".0.0",
    type: "module",
    main: "index.js",
    exports: {
      ".": "./index.js",
      "./package.json": "./package.json",
      "./cordis.patch.yml": "./cordis.patch.yml",
    },
    dsh: {},
    ...extra,
  });
  fs.writeFileSync(path.join(dir, "index.js"), source);
}

async function migration() {
  const name = "cua-migration",
    base = await owned.init(name);
  const nm = path.join(base, "node_modules"),
    pkg = path.join(base, "package.json"),
    patch = path.join(base, "cordis.patch.yml");
  fs.mkdirSync(nm, { recursive: true });
  const manifest = read(pkg);
  const dump = () => owned.exec("dsh", ["--profile", name, "--dump-config"]);
  for (const mode of ["installed", "selected", "disabled"]) {
    const before = structuredClone(manifest);
    before.dependencies = { ...before.dependencies, [retired]: "*" };
    if (mode !== "installed") before.dsh.profile.bundles.push(retired);
    write(pkg, before);
    fs.writeFileSync(
      patch,
      mode === "disabled"
        ? "- id: ui-cua\n  config: { enabled: false }\n"
        : "[]\n",
    );
    const diagnostics = () => bundleSelection(nm, version).diagnostics;
    assert.ok(
      diagnostics().some(
        (item) =>
          item.kind ===
          "retired-cua-" + (mode === "installed" ? "installed" : "selected"),
      ),
    );
    await dump();
    const after = read(pkg);
    assert.ok(
      !Object.hasOwn(after.dependencies, retired) &&
        !after.dsh.profile.bundles.includes(retired),
    );
    assert.deepEqual(diagnostics(), []);
    const result = fs.readFileSync(patch, "utf8");
    const rows = parse(result).filter((row) => row.id === "ui-cua");
    assert.equal(rows.length, mode === "installed" ? 0 : 1);
    assert.equal(
      rows[0]?.config.enabled,
      mode === "installed" ? undefined : mode === "selected",
    );
    await dump();
    assert.equal(fs.readFileSync(patch, "utf8"), result);
  }
  return {
    installedOnly: true,
    selected: true,
    disabledPreserved: true,
    idempotent: true,
  };
}

async function inspect() {
  const name = "bindings",
    // import.meta.url is canonical even when macOS TMPDIR uses /var.
    profile = fs.realpathSync(await owned.init(name)),
    nm = path.join(profile, "node_modules");
  const receipt = path.join(owned.root, "receipt.json");
  const packageFile = path.join(profile, "package.json"),
    pkg = read(packageFile);
  pkg.dependencies ??= {};
  const fixtureBody = String.raw`import {fileURLToPath} from 'node:url';
 import {dirname,relative} from 'node:path';
 import {readFileSync,writeFileSync} from 'node:fs';
 export const inject=["pluginManager"];
 export async function apply(ctx) {
  const root=dirname(fileURLToPath(import.meta.url));
  const name=JSON.parse(readFileSync(root+'/package.json')).name;
  const id=ctx.fiber.entry.id;
  const data={id,packageName:name,entryFile:relative(root,fileURLToPath(import.meta.url)),packageVersion:JSON.parse(readFileSync(root+'/package.json')).version,
    packagePath:relative(NM,root).replaceAll("\\","/")};
  if(id.endsWith('shared-first')){
    const event=Symbol('owned'),calls=[];
    const a=ctx.on(event,()=>{calls.push(1);throw Error("first")});
    const b=ctx.on(event,()=>{calls.push(2);throw Error("second")});
    const c=ctx.on(event,()=>calls.push(3));
    try {ctx.emit(event)}catch(e){data.errors=e instanceof AggregateError?e.errors.map(x=>x.message):[]}
    a();b();ctx.emit(event);c();ctx.emit(event);
    data.calls=calls;
    const listing=await ctx.pluginManager.listPlugins();
    data.manager=listing.filter(row=>row.moduleName===name).map(({entryId,moduleName})=>({entryId,moduleName}));
    data.loader=[...ctx.loader.entries()].filter(entry=>entry.options.name===name)
      .map(entry=>({entryId:entry.id,moduleName:entry.options.name}));
  }
  writeFileSync(RECEIPT+"-"+id.split(":").at(-1).replace(/[^a-z0-9-]/gi,"_"),JSON.stringify(data));
 }`
    .replace("NM", JSON.stringify(nm))
    .replace("RECEIPT", JSON.stringify(receipt));
  const addSubpath = (dir, subpath) => {
    const file = path.join(dir, "package.json");
    const metadata = read(file);
    metadata.exports["./" + subpath] = "./" + subpath + ".js";
    write(file, metadata);
    fs.writeFileSync(path.join(dir, subpath + ".js"), fixtureBody);
  };
  for (const module of [shared, fallback]) {
    pkg.dependencies[module] = "1.0.0";
    fixture(path.join(nm, module), module, 1, {}, fixtureBody);
  }
  addSubpath(path.join(nm, fallback), "active");
  for (const [index, tag] of ["first", "second"].entries()) {
    const owner = "@dsc-check/" + tag,
      base = path.join(nm, owner);
    pkg.dependencies[owner] = "1.0.0";
    pkg.dsh.profile.bundles.push(owner);
    fixture(base, owner, 1, {
      dsh: { bundle: { patch: "./cordis.patch.yml" } },
      [index ? "dependencies" : "optionalDependencies"]: {
        [shared]: index ? "3.0.0" : "2.0.0",
      },
      peerDependencies: { [fallback]: "*" },
    });
    fixture(
      path.join(base, "node_modules", shared),
      shared,
      index + 2,
      {},
      fixtureBody,
    );
    addSubpath(path.join(base, "node_modules", shared), "unused");
    fs.writeFileSync(
      path.join(base, "cordis.patch.yml"),
      `- insert:
  - id: shared-${tag}
    name: '${shared}'
` +
        (index
          ? "- id: unused-row\n  disabled: true\n"
          : `  - id: fallback-row
    name: '${fallback}/active'
  - id: unused-row
    name: '${shared}/unused'
`),
    );
  }
  write(packageFile, pkg);
  const { report } = extractWithProvenance(nm, { dshVersion: version });
  assert.equal(report.perPlugin[shared].version, "2.0.0");
  assert.equal(report.perPlugin[fallback].version, "1.0.0");
  assert.deepEqual(report.perPlugin[shared].entryFiles, ["index.js"]);
  assert.deepEqual(report.perPlugin[fallback].entryFiles, ["active.js"]);
  assert.equal(
    fs.readdirSync(owned.root).filter((f) => f.startsWith("receipt.json-"))
      .length,
    0,
  );
  const host = await owned.boot(name);
  try {
    assert.ok(host.url, "owned fixture host failed");
    const files = () =>
      fs.readdirSync(owned.root).filter((f) => f.startsWith("receipt.json-"));
    await poll(
      () => files().length === 3,
      "incomplete fixture observations",
      8000,
    );
    const observations = files().map((f) => read(path.join(owned.root, f)));
    for (const row of observations) {
      assert.deepEqual(report.perPlugin[row.packageName].entryFiles, [
        row.entryFile,
      ]);
      assert.ok(
        matchesLoadedPackage(report.perPlugin[row.packageName], row),
        JSON.stringify(row),
      );
    }
    const first = observations.find((row) => row.calls);
    assert.deepEqual(first.calls, [1, 2, 3, 3]);
    assert.deepEqual(first.errors, ["first", "second"]);
    const manager = await pluginInventory({ listPlugins: () => first.manager });
    const ids = observations
      .filter((row) => row.packageName === shared)
      .map((r) => r.id)
      .sort();
    assert.equal(ids.length, 2);
    assert.deepEqual(manager.rows.map((row) => row.id).sort(), ids);
    assert.deepEqual(first.loader.map((row) => row.entryId).sort(), ids);
    return observations;
  } catch (error) {
    throw Error(error.message + " " + redactLiveUrl(host.output).slice(-1800));
  } finally {
    await owned.stop(host);
  }
}

try {
  assert.equal(
    (await owned.exec("dsh", ["--version"])).trim().split("\n").at(-1),
    version,
  );
  const cua = await migration();
  const rows = await inspect();
  console.log(JSON.stringify({ version, cua, rows }, null, 2));
} finally {
  await owned.cleanup();
}
