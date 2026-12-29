#!/usr/bin/env node
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exerciseProbe401 } from "./rc401-probe.mjs";
export function exercisePresets401() {
  return exerciseProbe401(
    new URL("./rc401-preset-fixture.mjs", import.meta.url),
    (row) => {
      assert.deepEqual(Object.keys(row), ["chat", "standard", "ptc"]);
      return row;
    },
  );
}
if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await exercisePresets401(), null, 2));
