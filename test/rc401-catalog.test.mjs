import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { run } from "../bin/compat-check.mjs";
import { toJSON } from "../lib/report.mjs";
import { assertReportBody } from "../lib/contracts.mjs";
import { loadCatalog } from "../lib/catalog.mjs";
import { SUPPORTED_PREVIEW_VERSIONS } from "../lib/upgrade-contract.mjs";
import { packageFixture } from "./fixture-utils.mjs";
import { openSourceArchive, sha256 } from "../tools/catalog/source-archive.mjs";
import {
  auditSignatures,
  signatureArrays,
} from "../tools/catalog/static-signatures.mjs";

const root = path.resolve(import.meta.dirname, "..");
const version = "0.4.0-rc.1";
const review = JSON.parse(
  fs.readFileSync(path.join(root, "rules/dsh-" + version + "-review.json")),
);
const { catalog, evidence } = loadCatalog(root, version);
test("rc.1 reference is pinned, certified only for its exact target", () => {
  assert.equal(evidence.verified, true);
  assert.deepEqual(evidence.certifiedVersions, [version]);
  assert.equal(evidence.referenceVersion, version);
  assert.equal(evidence.sha256, review.catalogue.sha256);
  assert.equal(SUPPORTED_PREVIEW_VERSIONS.includes(version), true);
  assert.equal(loadCatalog(root, "0.4.0-rc.3").evidence.verified, false);
  const prior = loadCatalog(root, review.baseline).catalog;
  for (const side of ["host", "client"]) {
    const current = catalog[side],
      before = prior[side],
      record = review.comparison[side];
    assert.equal(catalog._sourceSha256[side], review.desktop.sources[side]);
    assert.equal(Object.keys(current).length, record.services);
    assert.equal(
      Object.values(current).reduce((n, v) => n + v.methods.length, 0),
      record.methods,
    );
    for (const [suffix, a, b] of [
      ["Added", current, before],
      ["Removed", before, current],
    ]) {
      assert.deepEqual(
        Object.keys(a)
          .filter((k) => !Object.hasOwn(b, k))
          .sort(),
        record["services" + suffix].slice().sort(),
      );
      const changed = Object.keys(a)
        .sort()
        .flatMap((service) =>
          a[service].methods
            .filter((m) => !b[service]?.methods.includes(m))
            .map((method) => ({ service, method })),
        );
      assert.deepEqual(changed, record["methods" + suffix]);
    }
  }
});
test("rc.1 report keeps nested services separate and rejects forged certification", (t) => {
  const f = packageFixture(`export const inject=["std:timer","forge:review"];
  export function apply(ctx){ctx.std.timer.timeout(fn,1);ctx.forge.review.read(id);ctx.forge.readReview(id);ctx.timer.timeout(fn,1);ctx.on("evt",fn,true);ctx.agentLoop.create(opts)}`);
  t.after(() => f.cleanup());
  const body = toJSON(
    run({
      nm: f.nm,
      dshVersion: version,
      baseline: false,
      _ignoreAutoProbe: true,
    }),
  );
  assertReportBody(body);
  const p = body.plugins.sample;
  assert.deepEqual(
    p.findings
      .filter((x) => x.category === "api-migration")
      .map((x) => x.method)
      .sort(),
    ["create", "on", "readReview", "timer"],
  );
  for (const key of ["std:timer", "forge:review"]) {
    assert.ok(!p.findings.some((f) => f.service === key));
    assert.ok(p.coverage.limitations.some((s) => s.includes(key + ".")));
  }
  body.catalog.verified = false;
  assert.throws(() => assertReportBody(body), /catalog/);
});
const archive = process.env.DSC_RC40_1_SOURCE_ARCHIVE;
test(
  "pinned rc.1 TypeScript declarations reproduce both desktop catalogues",
  { skip: !archive },
  () => {
    const read = openSourceArchive(
      archive,
      version,
      review.upstream.sourceArchiveSha256,
    );
    for (const side of ["host", "client"]) {
      const item = review.comparison[side],
        bytes = read(item.path);
      assert.equal(sha256(bytes), item.sourceSha256);
      const parsed = auditSignatures(signatureArrays(bytes.toString()));
      assert.deepEqual(parsed.methods, catalog[side]);
      for (const [key, value] of Object.entries(parsed.summary))
        assert.equal(item[key], value);
    }
  },
);
