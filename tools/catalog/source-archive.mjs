/** Read only bounded, SHA-pinned upstream source files. Never extract to disk. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function openSourceArchive(archive, version, expected) {
  const stat = fs.lstatSync(archive);
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024)
    throw Error("Invalid archive type or size");
  const input = fs.readFileSync(archive);
  if (sha256(input) !== expected)
    throw Error("Unexpected source archive for " + version);
  const root = "deepseek-harness-dsh-v" + version + "/";
  const files = new Map();
  return function read(file) {
    if (
      !/^(?:packages|vendor)\/(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_.-]+\.ts$/.test(
        file,
      )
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
