/** Static DSH 0.3 row binding. No module import, global lookup or profile edits. */
import { bindsBundleRows } from "./upgrade-contract.mjs";
import { release } from "node:os";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { patchMounts } from "./patch-mounts.mjs";
import { readStaticFile, inputError } from "./static-input.mjs";
import { declaredSupport } from "./declarations.mjs";

const platforms = new Set([
  "aix",
  "android",
  "darwin",
  "freebsd",
  "haiku",
  "linux",
  "openbsd",
  "sunos",
  "win32",
  "cygwin",
  "netbsd",
  "wsl",
]);
function platformAdmission(values, platform, env, osRelease) {
  if (values === undefined) return true;
  if (
    !Array.isArray(values) ||
    !values.length ||
    !values.every((v) => platforms.has(v))
  )
    return null;
  return (
    values.includes(platform) ||
    (platform === "linux" &&
      values.includes("wsl") &&
      Boolean(
        env.WSL_DISTRO_NAME ||
          env.WSL_INTEROP ||
          osRelease.toLowerCase().includes("microsoft"),
      ))
  );
}
const CUA = "@deepseek-ai/dsh-cua-bundle";
const missing = (error) => ["ENOENT", "ENOTDIR"].includes(error.code);
const inside = (root, dir) => dir === root || dir.startsWith(root + path.sep);
const valid = (value) =>
  typeof value === "string" &&
  value.length <= 214 &&
  /^(?:@[a-z0-9_-][a-z0-9_.-]*\/)?[a-z0-9_-][a-z0-9_.-]*$/i.test(value);
function externalPackage(specifier, owner) {
  const parts = specifier.split("/");
  const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
  if (
    valid(name) &&
    name !== owner &&
    !name.startsWith("@deepseek-ai/") &&
    !parts.some((part) => !part || part === ".." || part === ".")
  )
    return name;
}

export { bindsBundleRows };

// An override can address an id inserted by an earlier layer. Compose the
// already bounded inputs in profile order, retaining the original patch
// directory and the owner of each row. Only relative names and locations
// may cross the snapshot boundary, never YAML, configs or live roots.
function composeLayers(layers, check) {
  const byOwner = new Map(
    [...layers.keys()].map((owner) => [
      owner,
      { mounts: [], configSites: [], complete: true },
    ]),
  );
  const combined = patchMounts([...layers.values()].flat(), {
    reindexGroups: true,
    check,
    limits: { yamlFiles: 512, yamlNodes: 100000, yamlDepth: 32 },
    read: (file) => file.text,
    note(_kind, file) {
      if (file) byOwner.get(file.owner).complete = false;
      else for (const layer of byOwner.values()) layer.complete = false;
    },
    onMount(file, name) {
      if (file) byOwner.get(file.owner).mounts.push(name);
    },
  });
  if (!combined.inserted) return;
  for (const { file, ...site } of combined.configSites)
    byOwner.get(file.owner).configSites.push({ ...site, file: file.path });
  return byOwner;
}

// A profile's ordinary imports stay untouched. Only names inserted and declared
// by a selected bundle move, and the first owner wins even for later bundles.
export function bundleSelection(
  nm,
  version,
  {
    check = () => {},
    onRead,
    exemptions,
    platform = process.platform,
    env = process.env,
    osRelease = release(),
  } = {},
) {
  const selected = new Map(),
    diagnostics = [];
  const result = { selected, diagnostics };
  if (!bindsBundleRows(version)) return result;
  const root = fs.realpathSync(nm);
  // Profiles may share a physical package store. A named node_modules link
  // belongs to the requesting profile, while imports use real owner anchors.
  const requested = path.resolve(nm);
  const profileModules =
    path.basename(requested) === "node_modules" ? requested : root;
  if (path.basename(profileModules) !== "node_modules") return result;
  const hash = createHash("sha256");
  const add = (...values) => hash.update(JSON.stringify(values) + "\n");
  const limit = () => {
    throw inputError("STATIC_INVENTORY_BUDGET", "组合包解析超过预算");
  };
  let remaining = 2 * 1024 * 1024,
    lookups = 0,
    files = 0;
  const observe = (file) => {
    check();
    if (++lookups > 4096) limit();
    try {
      const dir = fs.realpathSync(file);
      if (!inside(root, dir)) throw Error("Outside profile package tree");
      add(file, dir);
      return dir;
    } catch (e) {
      if (!missing(e)) throw e;
      add(file, null);
      return null;
    }
  };
  const read = (file) => {
    check();
    if (++files > 512 || remaining <= 0) limit();
    const bytes = readStaticFile(file, Math.min(65536, remaining), check);
    remaining -= bytes.length;
    onRead?.(bytes.length);
    add(file, createHash("sha256").update(bytes).digest("hex"));
    return bytes;
  };
  function resolve(anchor, name) {
    const searches = createRequire(
      path.join(anchor, "package.json"),
    ).resolve.paths(name);
    for (const dir of searches ?? []) {
      if (!inside(root, dir)) continue;
      const candidate = observe(path.join(dir, name));
      if (!candidate) continue;
      let meta;
      try {
        meta = JSON.parse(read(path.join(candidate, "package.json")));
      } catch (e) {
        if (missing(e)) continue;
        throw e;
      }
      if (
        meta?.name !== name ||
        typeof meta.version !== "string" ||
        !meta.version
      )
        throw Error("Package mismatch");
      return { root: candidate, meta };
    }
  }
  const issue = (file, kind = "bundle-resolution-uncertain") =>
    diagnostics.push({ kind, file });
  const failed = (e, owner) => {
    if (e.code === "STATIC_INVENTORY_BUDGET") throw e;
    issue(owner);
  };
  // With a malformed earlier layer, later layers cannot prove ownership.
  // Preserve any choices that were already established first.
  let unknownEarlier = false;
  const ambiguous = (owner) => {
    unknownEarlier = true;
    issue(owner);
  };
  const specifiers = new Map(),
    layerRoots = new Map(),
    localPatches = new Map(),
    layerFiles = new Map();
  let needsComposition = false;
  const layers = () => {
    let profile;
    try {
      profile = JSON.parse(
        read(path.join(path.dirname(profileModules), "package.json")),
      );
    } catch (e) {
      if (!missing(e)) failed(e, "package.json");
      return;
    }
    const configured = profile?.dsh?.profile?.bundles;
    const bundles = configured === undefined ? [] : configured;
    if (!Array.isArray(bundles) || bundles.some((b) => !valid(b)))
      return issue("package.json");
    if (bundles.length > 256) limit();
    result.owners = bundles;
    if (
      bundles.includes(CUA) ||
      Object.hasOwn(profile?.dependencies ?? {}, CUA)
    )
      issue(
        "package.json",
        bundles.includes(CUA)
          ? "retired-cua-selected"
          : "retired-cua-installed",
      );
    for (const owner of bundles) {
      // Official bundles live under the installation anchor, never a local
      // package with a matching name. Their content isn't supplied by --nm.
      if (owner.startsWith("@deepseek-ai/")) continue;
      let manifest;
      try {
        const anchor = observe(path.join(root, owner));
        if (!anchor) {
          ambiguous(owner);
          continue;
        }
        manifest = JSON.parse(read(path.join(anchor, "package.json")));
        const bundle = manifest.dsh?.bundle;
        if (manifest.name !== owner || !bundle) {
          ambiguous(owner);
          continue;
        }
        const admitted = platformAdmission(
          bundle.platforms,
          platform,
          env,
          osRelease,
        );
        add("platform", owner, admitted);
        if (!admitted) {
          if (admitted === null) issue(owner);
          continue;
        }
        const support = declaredSupport(manifest, version, { exemptions });
        if (
          support?.invalid ||
          (support?.rejected?.length && support.exempted !== true)
        ) {
          issue(owner);
          continue;
        }
        const dependencies = {
          ...manifest.optionalDependencies,
          ...manifest.dependencies,
        };
        layerRoots.set(owner, anchor);
        // Even a layer without dependencies can mount a profile package's
        // subpath. Collect its row names before deciding the resolution root.
        const patches = Array.isArray(bundle.patch)
          ? bundle.patch
          : [bundle.patch];
        if (!patches.length || patches.length > 64)
          throw Error("Invalid patch list");
        const sources = [];
        const parsed = patchMounts(patches, {
          root: anchor,
          reindexGroups: true,
          check,
          note() {},
          limits: { yamlFiles: 64, yamlNodes: 10000, yamlDepth: 32 },
          read(file) {
            if (typeof file !== "string" || path.isAbsolute(file))
              throw Error("Unknown patch");
            const local = path.resolve(anchor, file);
            if (!inside(anchor, local) || observe(local) !== local)
              throw Error("Invalid patch path");
            const text = read(local).toString("utf8");
            sources.push({ owner, root: anchor, path: file, text });
            return text;
          },
        });
        if (!parsed.inserted) {
          for (const name of Object.keys(dependencies)) {
            if (
              valid(name) &&
              !name.startsWith("@deepseek-ai/") &&
              !selected.has(name)
            )
              selected.set(name, { owner, uncertain: true });
          }
          throw Error("Unreadable bundle patch");
        }
        layerFiles.set(owner, sources);
        localPatches.set(owner, parsed);
        if (!parsed.complete) needsComposition = true;
        // A disabled insert still chooses the package for later active rows.
        for (const spec of parsed.inserted) {
          const name = externalPackage(spec, owner);
          if (!name) continue;
          if (!specifiers.has(name)) specifiers.set(name, new Set());
          if (selected.has(name) || !Object.hasOwn(dependencies, name))
            continue;
          selected.set(name, { owner, uncertain: true });
          try {
            const choice =
              !unknownEarlier &&
              typeof dependencies[name] === "string" &&
              resolve(anchor, name);
            if (!choice || !choice.meta.dsh) {
              issue(name);
              continue;
            }
            const rel = path
              .relative(root, choice.root)
              .split(path.sep)
              .join("/");
            selected.set(name, { ...choice, owner, relative: rel });
          } catch (e) {
            failed(e, name);
          }
        }
      } catch (e) {
        unknownEarlier = true;
        failed(e, owner);
      }
    }
  };
  layers();
  check();
  if (needsComposition && layerFiles.size > 1) {
    result.composed = composeLayers(layerFiles, check);
    if (!result.composed) {
      issue("package.json");
      for (const [name, choice] of selected)
        selected.set(name, { owner: choice.owner, uncertain: true });
    }
  }
  // Activation comes from the final rows. A layer resolves its own mounts
  // directly, so only other packages need these explicit import specifiers.
  for (const [owner, layer] of result.composed ?? localPatches) {
    for (const spec of layer.mounts) {
      const name = externalPackage(spec, owner);
      if (!name) continue;
      if (!specifiers.has(name)) specifiers.set(name, new Set());
      specifiers.get(name).add(spec);
    }
  }
  result.layers = new Set(layerRoots.keys());
  result.profileRows = new Map();
  for (const [name, rows] of specifiers) {
    const choice = selected.get(name);
    if (!choice) {
      // A row with no declaring bundle is resolved at the profile. It has
      // no bundle owner, even when a peer/dev dependency has the same name.
      if (!unknownEarlier) result.profileRows.set(name, [...rows]);
    } else if (!choice.uncertain) {
      if (layerRoots.has(name) && layerRoots.get(name) !== choice.root) {
        // Reports are keyed by package name. A layer and a row from distinct
        // physical copies cannot safely share entry points or configuration.
        selected.set(name, { owner: choice.owner, uncertain: true });
        issue(name);
      } else choice.specifiers = [...rows];
    }
  }
  result.digest = hash.digest("hex");
  return result;
}

export function selectionRecord(choice) {
  return choice.uncertain
    ? { owner: choice.owner, uncertain: true }
    : {
        owner: choice.owner,
        relative: choice.relative,
        version: choice.meta.version,
      };
}
