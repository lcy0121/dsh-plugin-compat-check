import test from "node:test";
import { CATALOG_REFERENCES } from "../lib/contracts.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { writePackageFixture } from "./fixture-utils.mjs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
const cli = new URL("../tools/author-ci.mjs", import.meta.url);
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-author-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "package");
  writePackageFixture(
    source,
    {
      name: "author-fixture",
      version: "1.0.0",
      type: "module",
      main: "index.js",
      dsh: {},
    },
    'throw Error("target code must never execute");export function apply(ctx){ctx.noSuchService.missing();}',
  );
  return { root, source };
}
function run(args) {
  return spawnSync(process.execPath, [cli.pathname, ...args], {
    encoding: "utf8",
    timeout: 45000,
    maxBuffer: 8 * 1024 * 1024,
  });
}
test("offline author matrix preserves exact catalogue/kernel results, identity and selected source without execution", (t) => {
  const f = fixture(t),
    r = run(["--package", f.source]);
  assert.notEqual(r.status, 3, r.stderr + r.stdout);
  const m = JSON.parse(r.stdout);
  assert.equal(m.kind, "plugin-compat-check/author-ci");
  const versions = CATALOG_REFERENCES.map((row) => row.version);
  assert.equal(versions.length, 9);
  assert.deepEqual(
    m.cells.map((c) => c.dshVersion),
    versions,
  );
  const explicit = run([
    "--package",
    f.source,
    "--versions",
    versions.join(","),
  ]);
  assert.equal(explicit.status, r.status);
  assert.deepEqual(
    JSON.parse(explicit.stdout).cells.map((c) => [
      c.dshVersion,
      c.identity.catalogSha256,
      c.kernelExitCode,
    ]),
    m.cells.map((c) => [
      c.dshVersion,
      c.identity.catalogSha256,
      c.kernelExitCode,
    ]),
  );
  for (const c of m.cells) {
    assert.equal(c.status, "analyzed");
    assert.equal(c.report.catalog.verified, true);
    assert.equal(c.report.catalog.targetVersion, c.dshVersion);
    assert.equal(c.kernelExitCode, c.report.exitCode);
    assert.equal(c.report.baseline, null);
    assert.equal(c.report.observation.mode, "catalogue");
    assert.equal(c.identity.package.name, "author-fixture");
    assert.match(c.identity.package.sha256, /^[a-f0-9]{64}$/);
  }
  assert.notEqual(m.gate.status, "pass");
  assert(
    !r.stdout.includes(f.root),
    "private/source absolute paths must not be exported",
  );
  assert.deepEqual(fs.readdirSync(f.root), ["package"]);
});
test("unknown versions and bad inputs fail closed with machine readable output", (t) => {
  const f = fixture(t);
  for (const args of [
    ["--package", f.source, "--versions", "99.0.0"],
    ["--package", f.source, "--versions", "^0.2.1"],
    [
      "--package",
      f.source,
      "--versions",
      Array.from({ length: 10 }, (_, i) => `0.2.${i}`).join(","),
    ],
    ["--package", f.source, "--versions", "0.2.1-rc.2,0.2.1-rc.2"],
    ["--package", path.join(f.root, "absent")],
    ["--package", f.source, "--typo"],
  ]) {
    const r = run(args);
    assert.equal(r.status, 3, r.stdout + r.stderr);
    const m = JSON.parse(r.stdout);
    assert.equal(m.gate.status, "error");
    assert.notEqual(m.gate.reasons.length, 0);
  }
});
test("sidecar probes and grants outside the selected source cannot change author CI", (t) => {
  const f = fixture(t),
    first = run(["--package", f.source]);
  fs.writeFileSync(
    path.join(f.root, "compatibility.json"),
    JSON.stringify({ "author-fixture@1.0.0": ["0.2.1-rc.2"] }),
  );
  fs.writeFileSync(path.join(f.root, "probe-report.json"), "{broken");
  const second = run(["--package", f.source]);
  assert.equal(first.status, second.status);
  assert.deepEqual(JSON.parse(first.stdout), JSON.parse(second.stdout));
});
test("new policy without previous evidence and malformed previous input cannot pass", (t) => {
  const f = fixture(t),
    policy = path.join(f.root, "policy.json");
  fs.writeFileSync(
    policy,
    JSON.stringify({
      schemaVersion: 1,
      mode: "new",
      severities: ["fatal", "feature-dead", "degraded"],
      certainties: ["certain", "suspected"],
      requireCompleteCoverage: true,
      allowVacuous: false,
    }),
  );
  for (const more of [[], ["--previous", policy]]) {
    const r = run(["--package", f.source, "--policy", policy, ...more]);
    assert.equal(r.status, 3, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout).gate.status, "error");
  }
});
test("standard serializers produce standalone output and retain the gate exit code", (t) => {
  const f = fixture(t),
    json = run(["--package", f.source]);
  for (const format of ["sarif", "junit"]) {
    const r = run(["--package", f.source, "--format", format]);
    assert.equal(r.status, json.status, r.stdout + r.stderr);
    if (format === "sarif") {
      assert.equal(JSON.parse(r.stdout).version, "2.1.0");
    } else {
      assert.match(r.stdout, /<testsuites|<testsuite/);
      assert.match(r.stdout, /author-fixture/);
    }
  }
});

test("bounded input rejects source symlinks, unsafe package links and oversized policy before execution", (t) => {
  const f = fixture(t),
    link = path.join(f.root, "linked");
  fs.symlinkSync(f.source, link, "dir");
  assert.equal(run(["--package", link]).status, 3);
  fs.symlinkSync(
    path.join(f.source, "index.js"),
    path.join(f.source, "linked.js"),
  );
  assert.equal(run(["--package", f.source]).status, 3);
  fs.unlinkSync(path.join(f.source, "linked.js"));
  const policy = path.join(f.root, "oversize.json");
  fs.writeFileSync(policy, " ".repeat(65537));
  assert.equal(run(["--package", f.source, "--policy", policy]).status, 3);
});

test("a mixed supported and unsupported matrix retains analyzed evidence and still fails closed", (t) => {
  const f = fixture(t),
    r = run(["--package", f.source, "--versions", "0.2.1-rc.2,99.0.0"]);
  assert.equal(r.status, 3);
  const m = JSON.parse(r.stdout);
  assert.equal(m.cells.length, 2);
  assert.equal(m.cells[0].status, "analyzed");
  assert.equal(m.cells[1].status, "unsupported");
  assert.equal(m.cells[1].report, null);
  assert.equal(m.gate.status, "error");
});
test("previous evidence is reusable only with exact comparable identities and detects changed source bytes", (t) => {
  const f = fixture(t),
    before = JSON.parse(run(["--package", f.source]).stdout),
    previous = path.join(f.root, "previous.json"),
    policy = path.join(f.root, "new-policy.json");
  fs.writeFileSync(previous, JSON.stringify(before));
  fs.writeFileSync(policy, JSON.stringify({ ...before.policy, mode: "new" }));
  fs.appendFileSync(
    path.join(f.source, "index.js"),
    "\n// changed artifact bytes",
  );
  const r = run([
    "--package",
    f.source,
    "--policy",
    policy,
    "--previous",
    previous,
  ]);
  assert.notEqual(r.status, 3, r.stdout + r.stderr);
  const m = JSON.parse(r.stdout);
  assert.notEqual(m.identity.package.sha256, before.identity.package.sha256);
  assert.notEqual(
    m.gate.status,
    "pass",
    "current limited coverage stays blocked even with old risks",
  );
  const wrong = JSON.parse(JSON.stringify(before));
  wrong.identity.rulesSha256 = "a".repeat(64);
  fs.writeFileSync(previous, JSON.stringify(wrong));
  assert.equal(
    run(["--package", f.source, "--policy", policy, "--previous", previous])
      .status,
    3,
  );
});

test("HTML displays one saved snapshot after source removal and preserves its gate", (t) => {
  const f = fixture(t),
    scanned = run(["--package", f.source]);
  const report = path.join(f.root, "report.json");
  fs.writeFileSync(report, scanned.stdout);
  fs.rmSync(f.source, { recursive: true });
  const r = run(["--report", report, "--format", "html"]);
  assert.equal(r.status, scanned.status, r.stdout + r.stderr);
  assert.match(r.stdout, /^<!doctype html>/i);
  assert.match(r.stdout, /Policy gate/);
  assert.match(r.stdout, /Kernel exit code/);
  assert.match(r.stdout, /Coverage/);
  assert.match(r.stdout, /Vacuous/);
  assert.match(r.stdout, /not business acceptance/);
  const evidence = r.stdout
    .match(/<pre id="evidence">([\s\S]*?)<\/pre>/)[1]
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  assert.deepEqual(JSON.parse(evidence), JSON.parse(scanned.stdout));
});

test("HTML CLI renders input errors and unknown versions as readable failing evidence", (t) => {
  const f = fixture(t);
  for (const more of [
    ["--versions", "99.0.0"],
    ["--typo", "bad"],
  ]) {
    const r = run(["--package", f.source, "--format", "html", ...more]);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /^<!doctype html>/i);
    assert.match(r.stdout, /Policy gate: error/);
    assert.match(r.stdout, /unsupported|Unknown, missing or duplicate option/);
  }
});

test("HTML saved report rejects invalid evidence, conflicting options, links and oversized inputs", (t) => {
  const f = fixture(t),
    report = path.join(f.root, "report.json");
  const m = JSON.parse(run(["--package", f.source]).stdout);
  m.cells[0].kernelExitCode = 99;
  fs.writeFileSync(report, JSON.stringify(m));
  assert.equal(run(["--report", report, "--format", "html"]).status, 3);
  for (const args of [
    ["--package", f.source],
    ["--versions", "0.2.1-rc.2"],
    ["--format", "json"],
  ]) {
    assert.equal(run(["--report", report, ...args]).status, 3);
  }
  fs.writeFileSync(report, " ".repeat(8 * 1024 * 1024 + 1));
  assert.equal(run(["--report", report, "--format", "html"]).status, 3);
});

test("HTML renders untrusted saved messages as inert text with no executable elements or links", (t) => {
  const f = fixture(t),
    report = path.join(f.root, "report.json");
  const m = JSON.parse(run(["--package", f.source]).stdout);
  const payload =
    '</pre><script>alert(1)</script><img src="https://evil.invalid/x" onerror="x">';
  m.limitations.push(payload);
  m.gate.reasons[0].message = payload;
  fs.writeFileSync(report, JSON.stringify(m));
  const r = run(["--report", report, "--format", "html"]);
  assert.equal(r.status, m.gate.exitCode);
  assert.doesNotMatch(r.stdout, /<script|<img|<a\s|<iframe/i);
  assert.match(r.stdout, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("saved unsupported and tool-error reports remain readable, contradictory failure metadata is rejected", (t) => {
  const f = fixture(t),
    report = path.join(f.root, "saved.json");
  for (const args of [["--package", f.source, "--versions", "99.0.0"], []]) {
    const m = JSON.parse(run(args).stdout);
    fs.writeFileSync(report, JSON.stringify(m));
    const r = run(["--report", report, "--format", "html"]);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /Target has no certified exact catalogue|Required:/);
    assert.doesNotMatch(r.stdout, /Invalid saved author CI evidence/);
  }
  const m = JSON.parse(
    run(["--package", f.source, "--versions", "99.0.0"]).stdout,
  );
  m.cells[0].kernelExitCode = 0;
  fs.writeFileSync(report, JSON.stringify(m));
  assert.match(
    run(["--report", report, "--format", "html"]).stdout,
    /Invalid saved author CI evidence/,
  );
});

test("invalid policies produce replayable error evidence with the last validated policy", (t) => {
  const f = fixture(t),
    policy = path.join(f.root, "invalid-policy.json"),
    saved = path.join(f.root, "error.json");
  for (const value of [null, [], {}, { schemaVersion: 1, mode: "typo" }]) {
    fs.writeFileSync(policy, JSON.stringify(value));
    const scanned = run(["--package", f.source, "--policy", policy]);
    assert.equal(scanned.status, 3);
    const original = JSON.parse(scanned.stdout);
    fs.writeFileSync(saved, scanned.stdout);
    const html = run(["--report", saved, "--format", "html"]);
    assert.equal(html.status, 3);
    const evidence = html.stdout
      .match(/<pre id="evidence">([\s\S]*?)<\/pre>/)?.[1]
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
    assert.deepEqual(
      JSON.parse(evidence),
      original,
      "HTML must retain the original policy error and gate",
    );
    assert.equal(original.policy.mode, "all");
    assert.match(original.gate.reasons[0].message, /Policy|policy/);
  }
});

test("dense matrix retains bounded tool-error evidence across every serialized view", async (t) => {
  const { authorCI, renderAuthorCI } = await import("../tools/author-ci.mjs");
  const f = fixture(t);
  fs.writeFileSync(
    path.join(f.source, "index.js"),
    'throw Error("never execute");export function apply(ctx){' +
      Array.from(
        { length: 3000 },
        (_, i) => `ctx.missingService${i}.call();`,
      ).join("") +
      "}",
  );
  const out = await authorCI(["--package", f.source]);
  assert.equal(
    out.gate.exitCode,
    3,
    "oversized complete evidence must fail closed",
  );
  assert.match(
    out.gate.reasons.map((r) => r.message).join(";"),
    /output.*budget|exceeded report budget/i,
  );
  for (const format of ["json", "html", "sarif", "junit"])
    assert(
      Buffer.byteLength(renderAuthorCI(out, format) + "\n") <= 8 * 1024 * 1024,
    );
});

test("dense accepted JSON can be reused as previous and replayed to HTML without losing evidence", (t) => {
  const f = fixture(t),
    saved = path.join(f.root, "dense.json"),
    policy = path.join(f.root, "new.json");
  fs.writeFileSync(
    path.join(f.source, "index.js"),
    "export function apply(ctx){" +
      Array.from(
        { length: 200 },
        (_, i) => `ctx.missingService${i}.call();`,
      ).join("") +
      "}",
  );
  const before = run(["--package", f.source]);
  assert.equal(before.status, 1, before.stderr);
  fs.writeFileSync(saved, before.stdout);
  const m = JSON.parse(before.stdout);
  assert(m.gate.reasons.length > 300);
  fs.writeFileSync(policy, JSON.stringify({ ...m.policy, mode: "new" }));
  const after = run([
    "--package",
    f.source,
    "--previous",
    saved,
    "--policy",
    policy,
  ]);
  assert.notEqual(after.status, 3, after.stdout + after.stderr);
  const html = run(["--report", saved, "--format", "html"]);
  assert.equal(html.status, before.status);
  const evidence = html.stdout
    .match(/<pre id="evidence">([\s\S]*?)<\/pre>/)[1]
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  assert.deepEqual(JSON.parse(evidence), m);
});

test("JSON fitting the read budget still fails closed when a complete display format would overflow", async (t) => {
  const { authorCI } = await import("../tools/author-ci.mjs");
  const f = fixture(t);
  fs.writeFileSync(
    path.join(f.source, "index.js"),
    "export function apply(ctx){" +
      Array.from(
        { length: 1500 },
        (_, i) => `ctx.missingService${i}.call();`,
      ).join("") +
      "}",
  );
  const result = await authorCI(["--package", f.source]);
  assert.equal(result.gate.exitCode, 3);
  assert.match(result.gate.reasons[0].message, /output.*budget/i);
});

test("an earlier eight-cell matrix replays without inventing or granting an rc.2 cell", (t) => {
  const f = fixture(t);
  const versions = CATALOG_REFERENCES.slice(0, -1).map((v) => v.version);
  const result = run(["--package", f.source, "--versions", versions.join(",")]);
  assert.notEqual(result.status, 3, result.stderr);
  const file = path.join(f.root, "saved.json");
  fs.writeFileSync(file, result.stdout);
  const replay = run(["--report", file, "--format", "html"]);
  assert.equal(replay.status, result.status, replay.stderr);
  assert.match(replay.stdout, /0\.2\.2-rc\.5/);
  assert.doesNotMatch(replay.stdout, /0\.3\.0-rc\.2/);
  const policy = path.join(f.root, "new-only.json");
  fs.writeFileSync(
    policy,
    JSON.stringify({ ...JSON.parse(result.stdout).policy, mode: "new" }),
  );
  const compared = run([
    "--package",
    f.source,
    "--previous",
    file,
    "--policy",
    policy,
  ]);
  assert.equal(compared.status, 3);
  assert.match(compared.stdout, /matrix|version|cell/i);
});
