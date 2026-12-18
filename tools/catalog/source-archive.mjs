/** Read only bounded, SHA-pinned upstream source files. Never extract to disk. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import semver from "semver";
import { readStaticFile } from "../../lib/static-input.mjs";

const typescript = /^(?:packages|vendor)\/(?:[\w-]+\/)+[\w.-]+\.tsx?$/;
const chatPreset =
  /^packages\/bundle\/(?:web-app|sdk-preset)\/presets\/chat\.patch\.yml$/;

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function openSourceArchive(archive, version, expected) {
  if (typeof version !== "string" || semver.valid(version) !== version)
    throw Error("Invalid source archive version");
  const input = readStaticFile(archive, 64 * 1024 * 1024);
  if (sha256(input) !== expected)
    throw Error("Unexpected source archive for " + version);
  const root = "deepseek-harness-dsh-v" + version + "/";
  const files = new Map();
  return function read(file) {
    if (
      typeof file !== "string" ||
      !(typescript.test(file) || chatPreset.test(file))
    )
      throw Error("Invalid source member");
    if (!files.has(file)) {
      const bytes = execFileSync("tar", ["-xzOf", "-", root + file], {
        input,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 30000,
      });
      if (!bytes.length) throw Error("Empty source member " + file);
      files.set(file, bytes);
    }
    return files.get(file);
  };
}
