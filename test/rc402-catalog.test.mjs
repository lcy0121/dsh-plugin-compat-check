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
const version = "0.4.0-rc.2";
const rule = (name) => path.join(root, "rules", name + ".json");
const review = JSON.parse(fs.readFileSync(rule("dsh-" + version + "-review")));
const prior = JSON.parse(
  fs.readFileSync(rule("dsh-" + review.baseline + "-review")),
);
const candidate = loadCatalog(
  root,
  version,
  rule("dsh-api-catalog-" + version),
);

test("rc.2 matches rc.1 signatures and has its own exact preview identity", () => {
  assert.equal(review.baseline, "0.4.0-rc.1");
  assert.equal(candidate.evidence.sha256, review.catalogue.sha256);
  assert.equal(candidate.evidence.verified, false);
  assert.equal(SUPPORTED_PREVIEW_VERSIONS.includes(version), true);
  const exact = loadCatalog(root, version);
  assert.equal(exact.evidence.verified, true);
  assert.equal(exact.evidence.referenceVersion, version);
  assert.deepEqual(exact.evidence.certifiedVersions, [version]);
  assert.equal(exact.evidence.sha256, review.catalogue.sha256);
  const previous = loadCatalog(root, review.baseline);
  assert.notEqual(exact.evidence.sha256, previous.evidence.sha256);
  assert.notEqual(
    review.upstream.sourceArchiveSha256,
    prior.upstream.sourceArchiveSha256,
  );
  for (const side of ["host", "client"]) {
    assert.deepEqual(candidate.catalog[side], previous.catalog[side]);
    assert.equal(
      candidate.catalog._sourceSha256[side],
      review.desktop.sources[side],
    );
    assert.equal(review.desktop.sources[side], prior.desktop.sources[side]);
    for (const key of ["sourceSha256", "signaturesSha256", "arraysSha256"]) {
      assert.equal(review.comparison[side][key], prior.comparison[side][key]);
    }
  }
});

test("rc.2 activates reviewed migration and argument rules without borrowing certification", (t) => {
  const f = packageFixture(
    `export function apply(ctx){
   ctx.agentLoop.create(data);
   ctx.sessionController.fork('session');
   ctx.on("evt",fn,true);
   ctx.forge.readReview(id);
 }`,
    {
      files: {
        "client.js": `export function apply(ctx){ctx.uiWorkspace.startSession(undefined,{whenDraftExists:'bad'})}`,
      },
      meta: {
        dsh: {
          bundle: { patch: "cordis.patch.yml" },
          client: { platform: "web" },
        },
        exports: { ".": "./index.js", "./client": "./client.js" },
      },
    },
  );
  t.after(f.cleanup);
  function scan(dshVersion) {
    const body = toJSON(
      run({ nm: f.nm, dshVersion, baseline: false, _ignoreAutoProbe: true }),
    );
    assertReportBody(body);
    assert.equal(body.catalog.verified, dshVersion === version);
    return body.plugins.sample.findings;
  }
  const rows = scan(version);
  const migrations = rows.filter((f) => f.category === "api-migration");
  assert.deepEqual(migrations.map((f) => f.method).sort(), [
    "create",
    "fork",
    "on",
    "readReview",
  ]);
  for (const finding of migrations) {
    assert.equal(finding.evidence.dshVersion, version);
    assert.ok(finding.basis.includes(version));
  }
  assert.ok(rows.some((f) => f.category === "api-argument-invalid"));
  assert.ok(
    !scan("0.4.0-rc.3").some((f) =>
      ["api-migration", "api-argument-invalid"].includes(f.category),
    ),
  );
});

const archive = process.env.DSC_RC40_2_SOURCE_ARCHIVE;
test(
  "rc.2 pinned declarations reproduce the host and client catalogues",
  { skip: !archive },
  () => {
    const read = openSourceArchive(
      archive,
      version,
      review.upstream.sourceArchiveSha256,
    );
    for (const side of ["host", "client"]) {
      const item = review.comparison[side];
      const bytes = read(item.path);
      assert.equal(sha256(bytes), item.sourceSha256);
      const { methods, summary } = auditSignatures(
        signatureArrays(bytes.toString()),
      );
      assert.deepEqual(methods, candidate.catalog[side]);
      for (const [key, value] of Object.entries(summary))
        assert.equal(item[key], value);
    }
  },
);
