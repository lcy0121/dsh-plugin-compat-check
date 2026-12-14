import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CATALOG_REFERENCES } from "../lib/contracts.mjs";
import { openSourceArchive, sha256 } from "../tools/catalog/source-archive.mjs";
import {
  signatureArrays,
  auditSignatures,
  compareSignatures,
} from "../tools/catalog/static-signatures.mjs";

const read = (file) => fs.readFileSync(new URL("../" + file, import.meta.url));
const review = JSON.parse(read("rules/dsh-0.3.0-rc.2-review.json"));
const {
  comparison: { history },
  upstream,
  desktop,
  catalogue,
} = review;
const sides = ["host", "client"];
const current = "0.3.0-rc.2";
const versions = [
  "0.2.2-rc.5",
  "0.2.3-alpha.1",
  "0.2.3-alpha.2",
  "0.2.3-alpha.3",
  "0.2.3-alpha.4",
  "0.3.0-alpha.1",
  "0.3.0-rc.1",
  current,
];

test("generated catalogue review uses literals, counts overloads and preserves property boundaries", () => {
  const input = (methods) =>
    "const SERVICE_API=[{key:'fixture',methods:" +
    JSON.stringify(methods.map((signature) => ({ signature }))) +
    "}] as const; const EVENT_API=[], TYPE_API=[];";
  const audit = (methods) => auditSignatures(signatureArrays(input(methods)));
  const a = audit([
    "@Remote async read(x: string): Promise<void>",
    "read(x: number): void",
    "readonly write: (x: number) => void",
  ]);
  assert.deepEqual(a.methods, { fixture: { methods: ["read"] } });
  assert.deepEqual(a.properties, ["fixture.write"]);
  assert.deepEqual(a.overloads, ["fixture.read"]);
  const b = audit([
    "read(x: number): void",
    "readonly write: (x: number) => void",
  ]);
  assert.deepEqual(compareSignatures(a, b), {
    services: { added: 0, removed: 0 },
    methods: { added: 0, removed: 0 },
    signatures: { added: 0, removed: 1 },
  });
  for (const source of [
    input([]).replace("'fixture'", "getKey()"),
    input([]).replace("methods:", "key:'again',methods:"),
    input([]).replace("TYPE_API=[]", "TYPE_API=[...dynamic]"),
    input([]).replace("TYPE_API=[]", "TYPE_API={}"),
    input([]) + "function f(){const EVENT_API=[];}",
    "const SERVICE_API=[];",
  ])
    assert.throws(() => signatureArrays(source), /catalogue/i);
  assert.throws(() => audit(["read(): void; extra():void"]));
});

test("eight distinct tags track runner layout and signature deltas without enrolling intermediate releases", () => {
  assert.deepEqual(
    history.map((h) => h.version),
    versions,
  );
  assert.equal(
    new Set(history.map((h) => h.sourceArchiveSha256)).size,
    versions.length,
  );
  for (const [index, h] of history.entries()) {
    assert.match(h.commit, /^[0-9a-f]{40}$/);
    assert.match(h.sourceArchiveSha256, /^[0-9a-f]{64}$/);
    assert.equal(
      h.hostRunner,
      index < 3 ? "tool-cordis" : "cordis-host-runner",
    );
    if (index > 0 && index < history.length - 1)
      assert(!CATALOG_REFERENCES.some((r) => r.version === h.version));
    for (const side of sides) {
      const summary = h[side];
      assert.equal(
        summary.signatures,
        summary.methods + summary.overloads + summary.properties,
      );
      for (const key of ["sourceSha256", "signaturesSha256", "arraysSha256"])
        assert.match(summary[key], /^[0-9a-f]{64}$/);
      if (index)
        for (const key of ["services", "signatures", "methods"]) {
          const { added, removed } = summary.delta[key];
          assert.equal(
            history[index - 1][side][key] + added - removed,
            summary[key],
          );
        }
    }
  }
  assert.equal(
    upstream.sourceArchiveSha256,
    history.at(-1).sourceArchiveSha256,
  );
  assert.equal(upstream.commit, history.at(-1).commit);
  assert.equal(sha256(read(catalogue.file)), catalogue.sha256);
  assert.equal(
    CATALOG_REFERENCES.find((c) => c.version === current).sha256,
    catalogue.sha256,
  );
  const catalog = JSON.parse(read(catalogue.file));
  assert.equal(catalog._dshVersion, current);
  for (const side of sides) {
    assert.equal(desktop.files[side].path, catalog._source[side]);
    assert.equal(desktop.files[side].sha256, catalog._sourceSha256[side]);
    assert.equal(
      upstream.npm.runners[side].catalogueSha256,
      catalog._sourceSha256[side],
    );
  }
  assert.deepEqual(catalogue.signatureAudit.host.annotated, [
    "execHostOption.state",
    "forgePanel.reviewRefresh",
    "forgePanel.reviewPoll",
    "forgePanel.reviewStage",
  ]);
});

// Mandatory issue CI supplies the rc.2 tarball. The optional full audit also
// verifies all earlier tags and the extracted npm and Desktop runner bytes.
const full = process.env.DSC_RC30_AUDIT_DIR;
const archive =
  process.env.DSC_RC30_2_SOURCE_ARCHIVE ||
  "tmp/028-development/inputs/0.3.0-rc.2.tgz";
async function verifyDistributionDigests() {
  const digest = async (file, expected) => {
    const hash = createHash("sha256"),
      integrity = createHash("sha512");
    for await (const chunk of fs.createReadStream(file)) {
      hash.update(chunk);
      integrity.update(chunk);
    }
    assert.equal(
      hash.digest("hex"),
      expected.sha256,
      path.basename(file) + " SHA-256",
    );
    if (expected.integrity)
      assert.equal(
        "sha512-" + integrity.digest("base64"),
        expected.integrity,
        path.basename(file) + " SHA-512",
      );
  };
  for (const name of ["dsh", "dsh-app-boot"])
    await digest(path.join(full, "inputs", name + ".tgz"), upstream.npm[name]);
  await digest(path.join(full, "inputs", "desktop.zip"), {
    sha256: desktop.zipSha256,
    integrity: "sha512-" + desktop.feedSha512,
  });
  if (process.env.DSC_RC30_DESKTOP_ASAR)
    await digest(process.env.DSC_RC30_DESKTOP_ASAR, {
      sha256: desktop.asarSha256,
    });
}
test(
  "independent TypeScript member review reproduces every registered method from pinned sources",
  {
    skip:
      !full &&
      !process.env.DSC_RC30_2_SOURCE_ARCHIVE &&
      !fs.existsSync(archive),
  },
  async (t) => {
    if (full) {
      await verifyDistributionDigests();
      t.diagnostic("Verified pinned npm packages and Desktop download");
    }
    const previous = {},
      first = {};
    for (const h of full ? history : history.slice(-1)) {
      const file = !full
        ? archive
        : h.version === versions[0] && process.env.DSC_RC22_5_SOURCE_ARCHIVE
          ? process.env.DSC_RC22_5_SOURCE_ARCHIVE
          : path.join(full, "inputs", h.version + ".tgz");
      const source = openSourceArchive(file, h.version, h.sourceArchiveSha256);
      for (const side of sides) {
        const member =
          side === "host"
            ? h.hostRunner + "/src/api-catalog.ts"
            : "cordis-client-runner/src/client/api-catalog.ts";
        const bytes = source("packages/extensions/" + member);
        const arrays = signatureArrays(bytes.toString());
        const audit = auditSignatures(arrays);
        const { delta, sourceSha256, ...summary } = h[side];
        const label = h.version + " " + side;
        assert.equal(sha256(bytes), sourceSha256, label + " source SHA-256");
        assert.deepEqual(audit.summary, summary, label + " signature summary");
        if (previous[side])
          assert.deepEqual(
            compareSignatures(previous[side], audit),
            delta,
            label + " delta",
          );
        previous[side] = audit;
        first[side] ??= audit;
        if ([versions[0], current].includes(h.version)) {
          const file = CATALOG_REFERENCES.find(
            (c) => c.version === h.version,
          ).file;
          assert.deepEqual(
            audit.methods,
            JSON.parse(read("rules/" + file))[side],
          );
        }
        if (h.version !== current) continue;
        const record = catalogue.signatureAudit[side];
        for (const key of ["properties", "overloads", "annotated"])
          assert.deepEqual(audit[key], record[key]);
        if (!full) continue;
        assert.deepEqual(
          compareSignatures(first[side], audit),
          record.deltaFromRc5,
        );
        const relative = desktop.files[side].path.split("/@deepseek-ai/")[1];
        for (const dir of ["asar", "runtime/node_modules/@deepseek-ai"]) {
          const built = fs.readFileSync(path.join(full, dir, relative));
          assert.equal(sha256(built), desktop.files[side].sha256);
          assert.deepEqual(signatureArrays(built.toString()), arrays);
        }
      }
    }
  },
);
