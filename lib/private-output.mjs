import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// A creation mode alone cannot tighten an existing file. Replace the entry
// atomically so old descriptors and hard links never receive the new bytes.
export function writePrivateFile(file, bytes) {
  const tmp = path.join(path.dirname(file), ".dsc-" + randomUUID() + ".tmp");
  const fd = fs.openSync(tmp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, bytes);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}
