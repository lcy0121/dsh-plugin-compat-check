/** A profile can point at another profile's package store. Keep its policy,
 * loader observations and stored reports local to the declaring directory.
 * Whole-profile aliases and ordinary installations retain their existing id. */
import fs from "node:fs";
import path from "node:path";

function identity(nodeModules, parent) {
  const logical = parent && path.join(parent, "node_modules");
  return {
    nodeModules,
    profileId:
      logical && logical !== nodeModules
        ? JSON.stringify([logical, nodeModules])
        : nodeModules,
  };
}
function profileParent(nm) {
  const dir = path.resolve(nm);
  return path.basename(dir) === "node_modules" ? path.dirname(dir) : null;
}
export async function resolveProfile(nm) {
  const parent = profileParent(nm);
  return identity(
    await fs.promises.realpath(nm),
    parent && (await fs.promises.realpath(parent)),
  );
}
export function baselineProfileId(nm) {
  try {
    const parent = profileParent(nm);
    return identity(fs.realpathSync(nm), parent && fs.realpathSync(parent))
      .profileId;
  } catch {
    // Preserve historical handling of missing targets.
    return path.resolve(nm);
  }
}
