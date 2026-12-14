// Test-only worker preload. Keep the first real file visible until the
// supervisor terminates this worker. Use a finite wait if supervision breaks.
import fs from "node:fs";
import path from "node:path";
import { workerData } from "node:worker_threads";

const first = path.join(
  workerData.root,
  "node_modules",
  "capture-fixture",
  "data-0.txt",
);
const write = fs.writeFileSync;
fs.writeFileSync = function (file, ...args) {
  const result = write.call(this, file, ...args);
  if (file === first)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
  return result;
};
