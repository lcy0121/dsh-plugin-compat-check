import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createRegression } from "../tools/real-regression.mjs";
import { rc30BusinessPlan, registryCohort } from "../tools/business-rc30.mjs";
import {
  insertDocument,
  editorFeatures,
} from "../tools/business-sidebar-ui.mjs";

const prior = createRegression("0.2.2-rc.5");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

const targets = [
  "0.3.0-rc.2",
  "0.3.0-rc.3",
  "0.3.0-rc.4",
  "0.3.0-rc.5",
  "0.4.0-rc.1",
  "0.4.0-rc.2",
];

for (const version of targets) {
  const regression = createRegression(version);
  const { manifest } = regression;
  test(
    version +
      " pins published action paths and keeps old installation failures separate",
    () => {
      assert.equal(manifest.dshVersion, version);
      assert.equal(
        manifest.catalogueFile,
        `rules/dsh-api-catalog-${version}.json`,
      );
      assert.equal(
        manifest.catalogueHash,
        sha(
          fs.readFileSync(
            new URL("../" + manifest.catalogueFile, import.meta.url),
          ),
        ),
      );
      const actions = manifest.suites.filter((p) => !p.admission || p.notRun);
      assert.deepEqual(
        actions.map((p) => [
          p.package,
          p.version,
          (p.notRun ?? p.cases).length,
        ]),
        [
          ["dsh-better-sidebar", "0.34.1", 2],
          ["dsh-better-sidebar", "0.35.1", 6],
          ["dshmarket", "1.88.2", 10],
          ["dsh-global-todo", "0.13.2", 3],
        ],
      );
      const rejections = manifest.suites.filter(
        (p) => p.admission && !p.notRun,
      );
      assert.deepEqual(
        rejections.map((p) => [p.package, p.version, p.cases]),
        prior.manifest.suites
          .slice(0, 4)
          .map((p) => [p.package, p.version, []]),
      );
      if (!actions[3].notRun)
        assert.deepEqual(actions[3], prior.manifest.suites.at(-1));
      assert.deepEqual(
        actions[0].cases,
        actions[1].cases.filter((c) => c.caseId.endsWith(".healthy")),
      );
      for (const p of actions.slice(0, 3)) {
        const inputs =
          p.suite === "market"
            ? [{ id: "market.note" }, { id: "market.favorite" }]
            : editorFeatures;
        assert.equal(rc30BusinessPlan("0.2.2-rc.5", p.suite, inputs), null);
        const reviewed = rc30BusinessPlan(version, p.suite, inputs);
        assert.deepEqual(reviewed.pin, p);
        for (const feature of reviewed.features) {
          assert(feature.spans.length > 1);
          for (const span of feature.spans) {
            assert.match(p.sourceHashes[span.file], /^[a-f0-9]{64}$/);
            assert(span.start > 0 && span.end >= span.start);
          }
        }
      }
      assert.notEqual(
        actions[0].sourceHashes["lib/client-editor.js"],
        actions[1].sourceHashes["lib/client-editor.js"],
      );
    },
  );

  test(
    version +
      " admission replay rejects the wrong version, changed profile, generic errors and missing cleanup",
    (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-admission-test-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const pin = manifest.suites.find((p) => p.admission);
      const target = pin.package + "@" + pin.version;
      const row = {
        kind: "plugin-compat-check/default-admission",
        schemaVersion: 1,
        suite: pin.suite,
        dshVersion: version,
        target,
        sampleId: randomUUID(),
        observedAt: new Date().toISOString(),
        exitCode: 1,
        before: sha("before"),
        after: sha("before"),
        moduleAbsent: true,
        privateRootRemoved: true,
        diagnostic:
          "dsh: installation rejected: Plugin " +
          target +
          " is incompatible with dsh " +
          version +
          ": requirements {}. Exact-version exemption: not active.\ndsh: nothing was installed.",
      };
      const replay = (patch) => {
        fs.writeFileSync(
          path.join(dir, "admission.json"),
          JSON.stringify({ ...row, ...patch }),
        );
        return regression.validateCohort(dir, pin.suite);
      };
      const valid = replay({});
      assert.equal(valid.knownOutcomes, 0);
      assert.deepEqual(valid.boundaries, []);
      assert.equal(valid.modes, undefined);
      assert.equal(valid.admission.outcome, "version-rejected");
      for (const patch of [
        { dshVersion: "0.3.0-rc.1" },
        { dshVersion: version === "0.3.0-rc.2" ? "0.3.0-rc.3" : "0.3.0-rc.2" },
        { target: "other@0.1.2" },
        { exitCode: 0 },
        { after: sha("after") },
        { moduleAbsent: false },
        { privateRootRemoved: false },
        { diagnostic: "Network timeout" },
        { diagnostic: row.diagnostic.replace("not active", "active") },
        {
          diagnostic: row.diagnostic.replace(
            "nothing was installed",
            "rolled back",
          ),
        },
        { observedAt: "unknown" },
      ])
        assert.throws(() => replay(patch), /installation rejection/);
    },
  );
}

test("each later registry host binds its own catalogue directly to the unchanged rc.2 plan", () => {
  const old = registryCohort(targets[0]);
  const digest = sha(
    fs.readFileSync(new URL("../tools/" + old.file, import.meta.url)),
  );
  const hashes = new Set([old.manifest.catalogueHash]);
  for (const version of targets.slice(1)) {
    const { file, manifest, sources } = registryCohort(version);
    assert.deepEqual(sources, [old.file, file]);
    assert.equal(manifest.cohortSha256, digest);
    const rejected = manifest.suites.filter((p) => p.notRun);
    assert.deepEqual(
      rejected.map((p) => [p.suite, p.cases.length, p.notRun.length]),
      ["0.4.0-rc.1", "0.4.0-rc.2"].includes(version)
        ? [
            ["market", 0, 10],
            ["holdout-todo", 0, 3],
          ]
        : [],
    );
    assert.deepEqual(
      manifest.suites.map((p) => {
        if (!p.notRun) return p;
        const { notRun, admission, ...rest } = p;
        assert.equal(admission, "version-rejected");
        return { ...rest, cases: notRun };
      }),
      old.manifest.suites,
    );
    for (const key of ["budgets", "holdoutSelection"])
      assert.deepEqual(manifest[key], old.manifest[key]);
    hashes.add(manifest.catalogueHash);
  }
  assert.equal(hashes.size, targets.length);
  for (const version of [
    "0.3.0-rc.1",
    "0.3.0-rc.6",
    "0.3.0",
    "0.3.0-rc.5+build",
    "0.4.0-rc.3",
    "0.4.0-rc.1+build",
  ])
    assert.throws(() => createRegression(version), /reviewed exact/);
});

test("editor input drives native Enter for every line including the final empty line", async () => {
  const events = [];
  await insertDocument(
    {
      send(method, event) {
        events.push([method, event.text ?? event.type, event.key]);
      },
    },
    "中文 🐟\nsecond line\n",
  );
  assert.deepEqual(events, [
    ["Input.insertText", "中文 🐟", undefined],
    ["Input.dispatchKeyEvent", "keyDown", "Enter"],
    ["Input.dispatchKeyEvent", "keyUp", "Enter"],
    ["Input.insertText", "second line", undefined],
    ["Input.dispatchKeyEvent", "keyDown", "Enter"],
    ["Input.dispatchKeyEvent", "keyUp", "Enter"],
  ]);
});
