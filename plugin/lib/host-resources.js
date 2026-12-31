import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function profileTarget(kernel, dir) {
  const { resolveProfile } = await import(
    pathToFileURL(path.join(kernel, "lib", "profile-identity.mjs")).href
  );
  return resolveProfile(dir);
}

// listPlugins provides loader rows only. Older managers may return an item
// ledger, which is the only evidence for a configuration contribution id.
export async function pluginInventory(manager) {
  const modern = typeof manager?.listPlugins === "function";
  const listing = modern
    ? await manager.listPlugins()
    : await manager?.list?.();
  const records = Array.isArray(listing)
    ? listing
    : (listing?.items ?? listing?.plugins);
  const rows = [],
    items = [];
  if (!Array.isArray(records)) return { rows, items };
  for (const item of records.slice(0, 20000)) {
    const id = modern
      ? item?.entryId
      : (item?.id ?? item?.entryId ?? item?.slotId);
    const packageName = modern
      ? item?.moduleName
      : (item?.packageName ?? item?.package ?? item?.name);
    if (
      typeof id !== "string" ||
      !id ||
      typeof packageName !== "string" ||
      !packageName
    )
      continue;
    rows.push({
      id,
      packageName,
      ...(modern ? { moduleName: item.moduleName } : {}),
      packageVersion: item.packageVersion,
      packagePath: item.packagePath,
    });
    if (!modern)
      items.push({
        id,
        packageName,
        label: typeof item.label === "string" ? item.label : null,
      });
  }
  return { rows, items };
}

/** Iterate without awaiting inactive fibers, and map only verified package identities. */
export function loaderObservations(ctx, manifests, items = []) {
  const rows = [],
    unmapped = [];
  const names = new Set(manifests.map((m) => m.name));
  const byId = new Map();
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, []);
    byId.get(item.id).push(item);
  }
  let loader;
  try {
    loader = ctx.get?.("loader", false) || ctx.loader;
  } catch {}
  if (!loader?.entries) return { rows, unmapped, available: false };
  try {
    let count = 0;
    for (const entry of loader.entries()) {
      if (count++ >= 20000) {
        unmapped.push("(entry limit)");
        break;
      }
      const opts = entry.options || {},
        id = entry.id ?? opts.id;
      // Nested entry ids are paths, not package names. Require an unambiguous
      // package identity; never let a colliding local id override module identity.
      const listing = byId.get(id) ?? [];
      if (
        listing.some(
          (row) => row.moduleName !== undefined && row.moduleName !== opts.name,
        )
      ) {
        unmapped.push(String(id ?? "(unknown)"));
        continue;
      }
      const explicit = [
        entry.packageName,
        opts.packageName,
        ...listing.map((i) => i.packageName),
      ].filter((v) => typeof v === "string" && v.length > 0);
      // An explicit identity outside the manifest set is still evidence: do
      // not discard it and borrow a different package's matching module name.
      const identities = new Set(explicit);
      if (typeof opts.name === "string" && names.has(opts.name))
        identities.add(opts.name);
      const candidate = identities.size === 1 ? [...identities][0] : null;
      const packageName = names.has(candidate) ? candidate : null;
      const code = entry.fiber?.state;
      const disabled = entry.disabled;
      const state =
        Number.isInteger(code) && typeof disabled === "boolean"
          ? ["PENDING", "LOADING", "ACTIVE", "FAILED", "DISPOSED", "UNLOADING"][
              code
            ] || "UNREADABLE"
          : "UNREADABLE";
      if (!packageName) {
        unmapped.push(String(id ?? "(unknown)"));
        continue;
      }
      const values = (key) =>
        new Set(
          [entry[key], opts[key], ...listing.map((row) => row[key])].filter(
            (v) => v != null,
          ),
        );
      const versions = values("packageVersion"),
        paths = values("packagePath");
      const [packageVersion] = versions,
        [packagePath] = paths;
      if (
        versions.size > 1 ||
        paths.size > 1 ||
        (packageVersion != null && typeof packageVersion !== "string") ||
        (packagePath != null &&
          (typeof packagePath !== "string" ||
            path.isAbsolute(packagePath) ||
            packagePath.split(/[\\/]/).includes("..")))
      ) {
        unmapped.push(String(id ?? "(unknown)"));
        continue;
      }
      rows.push({
        packageName,
        ...(packageVersion ? { packageVersion } : {}),
        ...(packagePath ? { packagePath } : {}),
        id,
        state,
        disabled: disabled === true,
        group: opts.group === true,
      });
    }
    return { rows, unmapped, available: true };
  } catch {
    return {
      rows,
      unmapped: [...unmapped, "(loader unreadable)"],
      available: false,
    };
  }
}

/** Diagnostics are opt-in, user-owned and refuse symlink output. */
export function privateDiagnostic(file, data) {
  if (!file) return false;
  const dir = path.dirname(file);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(dir);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid())
    )
      throw new Error(
        "Diagnostic directory must be private and owned by this user",
      );
    if (fs.existsSync(file) && !fs.lstatSync(file).isFile()) return false;
    // Never truncate a shared inode or expose a rewrite through older permissions.
    const temp = path.join(dir, ".diagnostic-" + randomUUID() + ".tmp");
    const fd = fs.openSync(temp, "wx", 0o600);
    try {
      try {
        fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n");
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return true;
  } catch {
    return false;
  }
}
