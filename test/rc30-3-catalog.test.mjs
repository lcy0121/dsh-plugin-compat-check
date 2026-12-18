import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { loadCatalog } from "../lib/catalog.mjs";
import { readStaticFile } from "../lib/static-input.mjs";
import { assertUpgradePreview } from "../lib/upgrade-contract.mjs";
import { openSourceArchive, sha256 } from "../tools/catalog/source-archive.mjs";
import {
  auditSignatures,
  compareSignatures,
  signatureArrays,
} from "../tools/catalog/static-signatures.mjs";

const root = path.resolve(import.meta.dirname, "..");
const readRule = (file) =>
  JSON.parse(fs.readFileSync(path.join(root, "rules", file)));
const previous = readRule("dsh-0.3.0-rc.2-review.json");
const current = readRule("dsh-0.3.0-rc.3-review.json");
const { upstream, desktop, catalogue, comparison } = current;
const sides = ["host", "client"];
const version = "0.3.0-rc.3";

test("rc.3 uses the reviewed runner bytes and adds exactly three host methods to rc.2", () => {
  const { catalog, evidence } = loadCatalog(root, version);
  const before = loadCatalog(root, previous.dshVersion).catalog;
  const semantic = readRule(current.semanticReview);
  assert.equal(current.dshVersion, version);
  assert.equal(catalog._dshVersion, version);
  assert.equal(evidence.selection, "exact");
  assert.equal(evidence.verified, true);
  assert.equal(evidence.sha256, catalogue.sha256);
  assert.equal(semantic.dshVersion, version);
  assert.equal(semantic.commit, upstream.commit);
  assert.equal(semantic.sourceTag, upstream.tag);
  assert.equal(semantic.sourceArchiveSha256, upstream.sourceArchiveSha256);
  assert.equal(comparison.baseline, previous.dshVersion);
  const baseline = structuredClone(previous.comparison.history.at(-1));
  for (const side of sides) {
    delete baseline[side].delta;
    assert.equal(desktop.files[side].path, catalog._source[side]);
    assert.equal(desktop.files[side].sha256, catalog._sourceSha256[side]);
    assert.equal(
      upstream.npm.runners[side].catalogueSha256,
      catalog._sourceSha256[side],
    );
  }
  assert.deepEqual(comparison.history[0], baseline);
  assert.deepEqual(catalogue.counts, {
    host: { services: 139, methods: 843 },
    client: { services: 8, methods: 46 },
  });
  before.host.appCastOverlays = { methods: ["register"] };
  before.host.userQuestions.methods.push("holdTimeout", "watchTimeout");
  assert.deepEqual(catalog.host, before.host);
  assert.deepEqual(catalog.client, before.client);
});

test("an unregistered DSH version cannot borrow rc.3 certification on either side of the CLI preview", () => {
  const future = "0.3.0-rc.4";
  for (const [from, to] of [
    [version, future],
    [future, version],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        "bin/compat-check.mjs",
        "--nm",
        "test/fixtures/labels",
        "--dsh-version",
        from,
        "--upgrade-to",
        to,
        "--json",
      ],
      { cwd: root, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(result.status, 3, result.stderr);
    const body = JSON.parse(result.stdout);
    assertUpgradePreview(body);
    assert.equal(body.status, "unsupported-version");
    assert.equal(body.exitCode, 3);
    assert.equal(body.catalogs, null);
  }
});

const full = process.env.DSC_RC30_3_AUDIT_DIR;
const archives = [
  process.env.DSC_RC30_2_SOURCE_ARCHIVE ||
    "tmp/028-development/inputs/0.3.0-rc.2.tgz",
  process.env.DSC_RC30_3_SOURCE_ARCHIVE || "tmp/029-dev/rc3.tgz",
];

// Optional offline distribution check. Use the same compressed runner bytes for
// digest verification and member selection, without executing the package.
async function distributions() {
  const { runners, ...cli } = upstream.npm;
  const built = {};
  for (const [key, pkg] of Object.entries({ ...cli, ...runners })) {
    const file = path.join(full, path.basename(pkg.name) + ".tgz");
    const bytes = readStaticFile(file, 16 * 1024 * 1024);
    assert.equal(sha256(bytes), pkg.sha256, key);
    assert.equal(
      "sha512-" + createHash("sha512").update(bytes).digest("base64"),
      pkg.integrity,
    );
    if (!sides.includes(key)) continue;
    const member =
      "package/" + desktop.files[key].path.split(pkg.name + "/")[1];
    const entry = execFileSync("tar", ["-xzOf", "-", member], {
      input: bytes,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30000,
    });
    assert.equal(sha256(entry), pkg.catalogueSha256);
    built[key] = signatureArrays(entry.toString());
  }
  const asar =
    process.env.DSC_RC30_3_DESKTOP_ASAR || path.join(full, "app.asar");
  for (const [file, size, digest, integrity] of [
    [
      path.join(full, "desktop.zip"),
      desktop.bytes,
      desktop.zipSha256,
      desktop.feedSha512,
    ],
    [asar, desktop.asarBytes, desktop.asarSha256],
  ]) {
    assert.equal(fs.statSync(file).size, size);
    const hash = createHash("sha256"),
      feed = createHash("sha512");
    for await (const chunk of fs.createReadStream(file)) {
      hash.update(chunk);
      if (integrity) feed.update(chunk);
    }
    assert.equal(hash.digest("hex"), digest);
    if (integrity) assert.equal(feed.digest("base64"), integrity);
  }
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "tools/catalog-review.mjs",
        "--before",
        previous.catalogue.file,
        "--candidate",
        catalogue.file,
        "--asar",
        asar,
        "--json",
      ],
      { cwd: root, timeout: 30000 },
    ),
  );
  assert.equal(result.sourceVerified, true);
  assert.deepEqual(result.diff, comparison.diff);
  return built;
}

function compareTypes(first, last) {
  const types = (rows) =>
    new Map(rows.map((row) => [row.name, row.declaration]));
  const before = types(first),
    after = types(last);
  assert.equal(before.size, first.length);
  assert.equal(after.size, last.length);
  return {
    added: [...after.keys()].filter((name) => !before.has(name)),
    changed: [...after.keys()].filter(
      (name) => before.has(name) && before.get(name) !== after.get(name),
    ),
    removed: [...before.keys()].filter((name) => !after.has(name)),
  };
}

// Both pinned archives are mandatory in test:issues. Local source-only clones
// can still run the catalogue and CLI checks without a network download.
test(
  "rc.2 and rc.3 pinned TypeScript arrays reproduce the catalogue, signature and type changes",
  {
    skip:
      !full &&
      !process.env.DSC_RC30_3_SOURCE_ARCHIVE &&
      !archives.every((file) => fs.existsSync(file)),
  },
  async () => {
    const runners = full && (await distributions());
    assert.throws(
      () => openSourceArchive(archives[1], "*", upstream.sourceArchiveSha256),
      /Invalid source archive version/,
    );
    const sources = [previous, current].map((review, index) => {
      const row = comparison.history[index];
      assert.equal(row.version, review.dshVersion);
      assert.equal(row.commit, review.upstream.commit);
      assert.equal(
        row.sourceArchiveSha256,
        review.upstream.sourceArchiveSha256,
      );
      assert.equal(row.bytes, fs.statSync(archives[index]).size);
      return openSourceArchive(
        archives[index],
        row.version,
        row.sourceArchiveSha256,
      );
    });
    for (const invalid of [
      "packages/../private.tsx",
      "packages/bundle/web-app/presets/other.patch.yml",
      "packages/bundle/other/presets/chat.patch.yml",
      "packages/client/*/ApprovalCard.tsx",
    ])
      assert.throws(() => sources[1](invalid), /Invalid source member/);
    for (const side of sides) {
      const file =
        side === "host"
          ? "packages/extensions/cordis-host-runner/src/api-catalog.ts"
          : "packages/extensions/cordis-client-runner/src/client/api-catalog.ts";
      const [before, after] = sources.map((source, index) => {
        const row = comparison.history[index];
        const bytes = source(file);
        const arrays = signatureArrays(bytes.toString());
        const audit = auditSignatures(arrays);
        const { sourceSha256, delta, ...summary } = row[side];
        assert.equal(sha256(bytes), sourceSha256);
        assert.deepEqual(audit.summary, summary);
        assert.deepEqual(
          audit.methods,
          loadCatalog(root, row.version).catalog[side],
        );
        return { arrays, audit, delta };
      });
      if (full) assert.deepEqual(runners[side], after.arrays);
      assert.deepEqual(
        compareSignatures(before.audit, after.audit),
        after.delta,
      );
      for (const key of ["properties", "overloads", "annotated"])
        assert.deepEqual(after.audit[key], catalogue.signatureAudit[side][key]);
      assert.deepEqual(after.arrays.EVENT_API, before.arrays.EVENT_API);
      if (side === "client") assert.deepEqual(after.arrays, before.arrays);
      else {
        assert.deepEqual(
          compareTypes(before.arrays.TYPE_API, after.arrays.TYPE_API),
          comparison.hostTypes,
        );
        const timed = ({ audit }) =>
          audit.signatures.find(
            ([key, text]) =>
              key === "userQuestions" && text.startsWith("async askTimed("),
          )[1];
        assert.doesNotMatch(timed(before), /timeoutMs\?: never/);
        assert.match(
          timed(after),
          /Omit<AskUserQuestionRequest, 'wait' \| 'timeoutMs'>.*timeoutMs\?: never/,
        );
        assert.deepEqual(comparison.changedSignatures, [
          "userQuestions.askTimed",
        ]);
      }
    }
  },
);
