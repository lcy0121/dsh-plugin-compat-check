import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { privateDiagnostic } from "../plugin/lib/host-resources.js";
import { writeBaseline } from "../lib/state-store.mjs";
import { writeJSON } from "../tools/live-acceptance-receipt.mjs";
import { acquireStateLock } from "../lib/state-lock.mjs";

const posix = { skip: process.platform === "win32" };
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-private-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
for (const [kind, write] of [
  ["diagnostic", privateDiagnostic],
  ["baseline", writeBaseline],
  ["live receipt", writeJSON],
]) {
  test(
    kind +
      " replaces an old shared file privately without modifying another link",
    posix,
    (t) => {
      const dir = workspace(t),
        target = path.join(dir, "target.json"),
        old = path.join(dir, "existing");
      fs.writeFileSync(old, "unchanged");
      fs.chmodSync(old, 0o644);
      fs.linkSync(old, target);
      write(target, { data: "local" });
      assert.equal(fs.statSync(target).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(fs.readFileSync(target, "utf8")), {
        data: "local",
      });
      assert.equal(fs.readFileSync(old, "utf8"), "unchanged");
      assert.equal(fs.statSync(old).mode & 0o777, 0o644);
      assert.deepEqual(fs.readdirSync(dir).sort(), ["existing", "target.json"]);
    },
  );
}
test(
  "private state lock and static receipts do not rely on the creating umask",
  posix,
  (t) => {
    const dir = workspace(t),
      lock = path.join(dir, "state.lock"),
      out = path.join(dir, "report"),
      nm = path.join(dir, "node_modules");
    fs.mkdirSync(nm);
    const handle = acquireStateLock(lock);
    try {
      assert.equal(fs.statSync(lock).mode & 0o777, 0o600);
    } finally {
      handle.release();
    }
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `process.umask(0);process.argv[1]="lib/extract.mjs";await import("./lib/extract.mjs")`,
        "extract",
        nm,
        out,
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(fs.statSync(out).mode & 0o777, 0o700);
    for (const file of ["static.json", "services.json", "provenance.json"])
      assert.equal(fs.statSync(path.join(out, file)).mode & 0o777, 0o600);
  },
);
