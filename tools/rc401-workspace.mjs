#!/usr/bin/env node
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exerciseProbe401 } from "./rc401-probe.mjs";

export function exerciseWorkspace401() {
  return exerciseProbe401(
    new URL("./rc401-workspace-fixture.mjs", import.meta.url),
    (row) => {
      assert.deepEqual(row, {
        sameTitleAndMainDirectory: 2,
        resources: 2,
        unauthorizedHostRejected: true,
        reservationReleased: true,
        forkWithoutSource: "session/not-found",
        searchFrames: ["done"],
        stopCount: 2,
      });
      return row;
    },
  );
}
if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await exerciseWorkspace401(), null, 2));
