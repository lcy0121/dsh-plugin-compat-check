import test from "node:test";
import assert from "node:assert/strict";
import { packageFixture, fixtureCatalog } from "./fixture-utils.mjs";
import { extractWithProvenance } from "../lib/extract.mjs";
import { buildVerdicts } from "../lib/verdict.mjs";
const version = "0.4.0-rc.1";
const source = `
import {JobRegistry as R,type JobEvent as E} from "@deepseek-ai/dsh-jobs";
export class Example extends R {}
export function observe(event:E) {
 switch(event.type) {
 case "registered":case "progress":case "stopping":case "removed":case "settled":case "output":break;
 }
}`;
function scan(text, target = version) {
  const f = packageFixture("", {
    files: {
      "plugin.ts": text,
      "cordis.patch.yml": "- insert:\n    - name: ./plugin.ts\n",
    },
  });
  try {
    const { report } = extractWithProvenance(f.nm, {
      catalog: fixtureCatalog,
      dshVersion: target,
    });
    const { plugins } = buildVerdicts({
      report,
      catalog: fixtureCatalog,
      rules: { services: {} },
      dshVersion: target,
    });
    return plugins.sample.findings
      .filter((x) => x.category === "api-migration")
      .map((f) => f.method);
  } finally {
    f.cleanup();
  }
}
test("rc.1 identifies concrete JobRegistry and old complete JobEvent dispatch only", () => {
  assert.deepEqual(scan(source), ["detach", "detached"]);
  assert.deepEqual(scan(source, "0.4.0-rc.2"), ["detach", "detached"]);
  assert.deepEqual(scan(source, "0.4.0-rc.3"), []);
  assert.deepEqual(scan(source, "0.3.0-rc.5"), []);
  assert.deepEqual(scan(source.replace("dsh-jobs", "unrelated")), []);
  assert.deepEqual(
    scan(
      source
        .replace("class Example", "abstract class Example")
        .replace('case "removed":', ""),
    ),
    [],
  );
  assert.deepEqual(
    scan(
      source
        .replace("R {}", "R { detach(){} }")
        .replace('case "removed":', 'case "detached":case "removed":'),
    ),
    [],
  );
});
