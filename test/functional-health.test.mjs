import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync, spawn } from "node:child_process";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const contract = await import("../lib/functional-health-contract.mjs").catch(
  () => ({}),
);
const health = await import("../tools/functional-health.mjs").catch(() => ({}));
const declaration = () => ({
  schemaVersion: 1,
  artifact: {
    name: "@health/fixture",
    version: "1.0.0",
    sha256: "a".repeat(64),
  },
  dshVersion: "0.2.1-rc.2",
  checks: [
    {
      id: "ready",
      type: "http",
      path: "/health",
      status: 200,
      json: { pointer: "/ready", equals: true },
    },
  ],
});

test("declarations reject executable, external and unbounded instructions", () => {
  assert.equal(typeof contract.validateFunctionalManifest, "function");
  assert.equal(contract.validateFunctionalManifest(declaration()).valid, true);
  for (const mutate of [
    (m) => (m.command = "echo unsafe"),
    (m) => (m.checks[0].headers = {}),
    (m) => (m.checks[0].path = "//example.com"),
    (m) => (m.checks[0].path = "/%2f%2fexample.com"),
    (m) => (m.checks[0].path = "/x?token=secret"),
    (m) => (m.checks[0].path = "/x\\evil"),
    (m) => m.checks.push({ ...m.checks[0] }),
    (m) => (m.artifact.version = "^1.0.0"),
    (m) =>
      (m.checks = Array.from({ length: 33 }, (_, i) => ({
        ...m.checks[0],
        id: "a" + i,
      }))),
  ]) {
    const value = declaration();
    mutate(value);
    assert.equal(
      contract.validateFunctionalManifest(value).valid,
      false,
      JSON.stringify(value),
    );
  }
});

test("HTTP evidence observes healthy, 503 and recovered endpoints without following redirects", async () => {
  assert.equal(typeof health.executeFunctionalChecks, "function");
  let status = 200,
    outsideHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "/outside" });
      res.end();
      return;
    }
    if (req.url === "/outside") outsideHits++;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(status === 503 ? "Unavailable" : '{"ready":true}');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const check = declaration().checks;
    assert.equal(
      (await health.executeFunctionalChecks(check, { origin }))[0].status,
      "pass",
    );
    status = 503;
    const failed = (await health.executeFunctionalChecks(check, { origin }))[0];
    assert.equal(failed.status, "failed");
    assert.equal(failed.evidence.httpStatus, 503);
    const [expected] = await health.executeFunctionalChecks(
      [{ id: "outage", type: "http", path: "/health", status: 503 }],
      { origin },
    );
    assert.equal(expected.status, "pass");
    status = 200;
    assert.equal(
      (await health.executeFunctionalChecks(check, { origin }))[0].status,
      "pass",
    );
    assert.equal(
      (
        await health.executeFunctionalChecks(
          [{ id: "redirect", type: "http", path: "/redirect", status: 200 }],
          { origin },
        )
      )[0].status,
      "error",
    );
    assert.equal(outsideHits, 0);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("review and invalid manifests never invoke DSH or create requested output", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-test-"));
  try {
    const bin = path.join(root, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, "dsh"),
      '#!/bin/sh\ntouch "$HEALTH_MARKER"\nexit 91\n',
      { mode: 0o700 },
    );
    const manifest = path.join(root, "manifest.json"),
      out = path.join(root, "out.json"),
      marker = path.join(root, "called");
    fs.writeFileSync(manifest, JSON.stringify(declaration()));
    const invoke = (extra) =>
      spawnSync(
        process.execPath,
        [
          "tools/functional-health.mjs",
          "--manifest",
          manifest,
          "--artifact",
          path.join(root, "missing.tgz"),
          "--out",
          out,
          ...extra,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: bin + path.delimiter + process.env.PATH,
            HEALTH_MARKER: marker,
          },
        },
      );
    const reviewed = invoke([]);
    assert.equal(reviewed.status, 0, reviewed.stderr);
    assert.equal(JSON.parse(reviewed.stdout).status, "reviewed");
    assert.equal(fs.existsSync(marker), false);
    assert.equal(fs.existsSync(out), false);
    const invalid = declaration();
    invalid.checks[0].command = "touch marker";
    fs.writeFileSync(manifest, JSON.stringify(invalid));
    assert.notEqual(invoke(["--run"]).status, 0);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const runtime = await import("../tools/functional-health-runtime.mjs").catch(
  () => ({}),
);
const sampleResult = () => ({
  schemaVersion: 1,
  kind: "plugin-compat-check/functional-health",
  status: "tested-pass",
  declaration: declaration(),
  identity: {
    artifact: {
      name: "@health/fixture",
      version: "1.0.0",
      sha256: "a".repeat(64),
    },
    dshVersion: "0.2.1-rc.2",
    manifestSha256: "b".repeat(64),
  },
  startedAt: "2026-10-22T00:00:00.000Z",
  completedAt: "2026-10-22T00:00:01.000Z",
  checks: [
    {
      id: "ready",
      type: "http",
      status: "pass",
      evidence: {
        httpStatus: 200,
        responseBytes: 14,
        jsonMatched: true,
        elapsedMs: 1,
      },
    },
  ],
  cleanup: { stopped: true, removed: true },
  limitations: [
    "Private profile is not an OS sandbox",
    "Declared checks are not complete business certification",
  ],
});
test("import validation rejects forged pass, incomplete cleanup and stale artifact identity", () => {
  assert.equal(typeof contract.validateFunctionalHealthResult, "function");
  assert.equal(
    contract.validateFunctionalHealthResult(sampleResult()).valid,
    true,
  );
  for (const mutate of [
    (r) => (r.checks[0].status = "failed"),
    (r) => (r.checks[0].evidence.jsonMatched = false),
    (r) => (r.checks[0].evidence.httpStatus = 503),
    (r) => (r.declaration.checks[0].status = 503),
    (r) => (r.declaration.artifact.version = "2.0.0"),
    (r) => (r.checks = []),
    (r) => (r.cleanup.stopped = false),
    (r) => (r.completedAt = "yesterday"),
    (r) => (r.identity.artifact.sha256 = "unknown"),
    (r) => (r.ok = true),
    (r) => (r.checks[0].evidence = { script: "evil" }),
    (r) => (r.startedAt = "2026-10-23T00:00:00.000Z"),
  ]) {
    const result = sampleResult();
    mutate(result);
    assert.equal(
      contract.validateFunctionalHealthResult(result).valid,
      false,
      JSON.stringify(result),
    );
  }
  assert.equal(
    contract.validateFunctionalHealthResult(sampleResult(), {
      artifact: {
        name: "@health/fixture",
        version: "2.0.0",
        sha256: "a".repeat(64),
      },
    }).current,
    false,
  );
});

test("tarball identity mismatch is rejected before any process starts", async () => {
  assert.equal(typeof runtime.verifyFunctionalArtifact, "function");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-artifact-"));
  try {
    const artifact = path.join(root, "bad.tgz");
    fs.writeFileSync(artifact, "untrusted bytes");
    assert.throws(
      () => runtime.verifyFunctionalArtifact(artifact, declaration().artifact),
      /SHA256/,
    );
    const manifest = path.join(root, "manifest.json"),
      out = path.join(root, "result.json"),
      bin = path.join(root, "bin"),
      marker = path.join(root, "called");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, "dsh"),
      `#!/bin/sh\ntouch '${marker}'\nexit 91\n`,
      { mode: 0o700 },
    );
    fs.writeFileSync(manifest, JSON.stringify(declaration()));
    const result = spawnSync(
      process.execPath,
      [
        "tools/functional-health.mjs",
        "--manifest",
        manifest,
        "--artifact",
        artifact,
        "--run",
        "--out",
        out,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH },
      },
    );
    assert.notEqual(result.status, 0);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function fixtureArtifact(root) {
  const body = Buffer.from(
    JSON.stringify({
      name: "@health/fixture",
      version: "1.0.0",
      type: "module",
      main: "index.js",
    }),
  );
  const header = tarHeader("package/package.json", body.length);
  const bytes = gzipSync(
    Buffer.concat([
      header,
      body,
      Buffer.alloc(((512 - (body.length % 512)) % 512) + 1024),
    ]),
  );
  const file = path.join(root, "fixture.tgz");
  fs.writeFileSync(file, bytes);
  return { file, sha256: createHash("sha256").update(bytes).digest("hex") };
}
test("artifact rejects growth after lstat and closes its descriptor before recovery", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-growth-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const artifact = fixtureArtifact(root),
    expected = { ...declaration().artifact, sha256: artifact.sha256 };
  const original = fs.readFileSync(artifact.file),
    lstat = fs.lstatSync,
    close = fs.closeSync,
    open = fs.openSync;
  let changed = false,
    closed = 0,
    reader;
  fs.lstatSync = function (file, ...args) {
    const value = lstat.call(this, file, ...args);
    if (file === artifact.file && !changed) {
      changed = true;
      fs.truncateSync(file, 33 * 1024 * 1024);
    }
    return value;
  };
  fs.openSync = function (file, flags, ...args) {
    const fd = open.call(this, file, flags, ...args);
    if (file === artifact.file && flags & fs.constants.O_NONBLOCK) reader = fd;
    return fd;
  };
  fs.closeSync = function (fd) {
    if (fd === reader) closed++;
    return close.call(this, fd);
  };
  try {
    assert.throws(
      () => runtime.verifyFunctionalArtifact(artifact.file, expected),
      /identity changed|byte budget|changed during/,
    );
  } finally {
    fs.lstatSync = lstat;
    fs.closeSync = close;
    fs.openSync = open;
  }
  assert.equal(closed, 1, "the rejected opened descriptor is closed");
  assert.throws(
    () => fs.fstatSync(reader),
    (e) => e.code === "EBADF",
  );
  fs.writeFileSync(artifact.file, original);
  assert.deepEqual(
    runtime.verifyFunctionalArtifact(artifact.file, expected),
    original,
  );
});

test(
  "artifact FIFO replacement cannot block the reader",
  { skip: process.platform === "win32" },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-fifo-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const artifact = fixtureArtifact(root);
    const script = `import fs from 'node:fs'; import {execFileSync} from 'node:child_process'; import assert from 'node:assert/strict';
    import {verifyFunctionalArtifact} from ${JSON.stringify(new URL("../tools/functional-health-runtime.mjs", import.meta.url).href)};
    const file=${JSON.stringify(artifact.file)}, original=fs.lstatSync; let changed=false;
    fs.lstatSync=function(f,...args){const st=original.call(this,f,...args);if(f===file&&!changed){changed=true;fs.unlinkSync(f);execFileSync('mkfifo',[f]);}return st;};
    assert.throws(()=>verifyFunctionalArtifact(file,{}),/identity changed|regular file/);`;
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", script],
      { encoding: "utf8", timeout: 5000 },
    );
    assert.equal(
      result.error,
      undefined,
      "reader must finish without a FIFO writer",
    );
    assert.equal(result.status, 0, result.stderr);
  },
);

test("artifact verification is supervised, cancellable and recovers after a startup deadline", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-worker-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const artifact = fixtureArtifact(root),
    expected = { ...declaration().artifact, sha256: artifact.sha256 };
  assert.equal(typeof runtime.verifyFunctionalArtifactInWorker, "function");
  await assert.rejects(
    runtime.verifyFunctionalArtifactInWorker(artifact.file, expected, {
      timeoutMs: 1,
    }),
    (e) => e.code === "DSC_WORKER_TIMEOUT",
  );
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(
    runtime.verifyFunctionalArtifactInWorker(artifact.file, expected, {
      signal: cancelled.signal,
    }),
    (e) => e.code === "DSC_WORKER_ABORTED",
  );
  let ticked = false;
  const timer = setTimeout(() => {
    ticked = true;
  }, 0);
  const bytes = await runtime.verifyFunctionalArtifactInWorker(
    artifact.file,
    expected,
  );
  clearTimeout(timer);
  assert.equal(
    ticked,
    true,
    "parent event loop remains available during verification",
  );
  assert.deepEqual(bytes, fs.readFileSync(artifact.file));
  await assert.rejects(
    runtime.verifyFunctionalArtifactInWorker(artifact.file, expected, {
      timeoutMs: 10001,
    }),
    /budget/,
  );
});

test("artifact growth during descriptor reads stays within the observed byte budget", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "dsc-health-read-growth-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const artifact = fixtureArtifact(root),
    expected = { ...declaration().artifact, sha256: artifact.sha256 },
    size = fs.statSync(artifact.file).size;
  const original = fs.readSync;
  let total = 0;
  fs.readSync = function (...args) {
    fs.truncateSync(artifact.file, 33 * 1024 * 1024);
    const n = original.apply(this, args);
    total += n;
    return n;
  };
  try {
    assert.throws(
      () => runtime.verifyFunctionalArtifact(artifact.file, expected),
      /changed during|byte budget/,
    );
  } finally {
    fs.readSync = original;
  }
  assert.ok(total <= size + 1, `read ${total} bytes from a growing artifact`);
});

test("cancelling runner preflight terminates verification without DSH or result and removes signal listeners", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-preflight-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const artifact = fixtureArtifact(root),
    manifest = declaration(),
    out = path.join(root, "result.json");
  manifest.artifact.sha256 = artifact.sha256;
  const before = process.listenerCount("SIGTERM"),
    beforeInt = process.listenerCount("SIGINT");
  const pending = runtime.runFunctionalHealth({
    manifest,
    artifact: artifact.file,
    out,
  });
  process.emit("SIGTERM");
  await assert.rejects(pending, (e) => e.code === "DSC_WORKER_ABORTED");
  assert.equal(fs.existsSync(out), false);
  assert.equal(process.listenerCount("SIGTERM"), before);
  assert.equal(process.listenerCount("SIGINT"), beforeInt);
  assert.deepEqual(
    await runtime.verifyFunctionalArtifactInWorker(
      artifact.file,
      manifest.artifact,
    ),
    fs.readFileSync(artifact.file),
  );
});

function fixtureDsh(
  root,
  { status = 200, stall = false, stallVersion = false, badLogin = false } = {},
) {
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const marker = path.join(root, "pid.json");
  fs.writeFileSync(
    path.join(bin, "dsh"),
    `#!${process.execPath}
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2);
if(args[0]==='--version'){${stallVersion ? `fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid,home:process.env.DSH_HOME}));setInterval(()=>{},1000);return;` : "console.log('0.2.1-rc.2');process.exit(0);"}}
if(args.includes('--dump-config')){fs.mkdirSync(path.join(process.env.DSH_HOME,'profiles/health'),{recursive:true});process.exit(0);}
if(args[0]==='plugin'){process.exit(0);}
if(!args.includes('--no-open'))process.exit(92);
fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid,home:process.env.DSH_HOME,account:process.env.OPENAI_API_KEY||null}));
${
  stall
    ? "setInterval(()=>{},1000);"
    : `const server=require('node:http').createServer((req,res)=>{
  const cookie='dsh-auth-owned=v1.fixture.signature';
  if(req.url==='/?token=owned-test'){
    res.writeHead(303,{location:'/unexpected','set-cookie':${badLogin}?'invalid=1':cookie+'; HttpOnly; Path=/'});res.end();return;
  }
  if(${badLogin}||req.url!=='/health')fs.writeFileSync(${JSON.stringify(marker + ".unexpected")},'unexpected request');
  const valid=req.method==='GET'&&req.headers.cookie===cookie&&!req.headers.authorization&&!req.headers['x-dsh-compat-request'];
  res.writeHead(valid?${status}:401,{'content-type':'application/json'});res.end('{"ready":true}');
});server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/?token=owned-test'));`
}
`,
    { mode: 0o700 },
  );
  return { bin, marker };
}
function fixtureArgs(root, artifact) {
  const manifest = declaration();
  manifest.artifact.sha256 = artifact.sha256;
  const file = path.join(root, "manifest.json");
  fs.writeFileSync(file, JSON.stringify(manifest));
  return [
    "tools/functional-health.mjs",
    "--manifest",
    file,
    "--artifact",
    artifact.file,
    "--run",
    "--out",
    path.join(root, "result.json"),
  ];
}
test("owned runner installs only reviewed bytes, records 503 and removes its host/profile", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-runner-"));
  try {
    const artifact = fixtureArtifact(root),
      fixture = fixtureDsh(root, { status: 503 });
    const result = spawnSync(process.execPath, fixtureArgs(root, artifact), {
      encoding: "utf8",
      env: {
        ...process.env,
        OPENAI_API_KEY: "must-not-inherit",
        PATH: fixture.bin + path.delimiter + process.env.PATH,
      },
      timeout: 15000,
    });
    assert.equal(result.status, 1, result.stderr + result.stdout);
    const output = JSON.parse(fs.readFileSync(path.join(root, "result.json")));
    assert.equal(output.status, "tested-failed");
    assert.equal(output.checks[0].evidence.httpStatus, 503);
    assert.equal(fs.existsSync(fixture.marker + ".unexpected"), false);
    assert.doesNotMatch(
      result.stdout + result.stderr + JSON.stringify(output),
      /owned-test|dsh-auth-|fixture\.signature/,
    );
    assert.equal(contract.validateFunctionalHealthResult(output).valid, true);
    const owned = JSON.parse(fs.readFileSync(fixture.marker));
    assert.equal(owned.account, null);
    assert.equal(fs.existsSync(owned.home), false);
    assert.throws(() => process.kill(owned.pid, 0), { code: "ESRCH" });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("a missing signed session stops checks without following login or falling back to Bearer", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-login-"));
  try {
    const artifact = fixtureArtifact(root);
    const fixture = fixtureDsh(root, { badLogin: true });
    const run = spawnSync(process.execPath, fixtureArgs(root, artifact), {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: fixture.bin + path.delimiter + process.env.PATH,
      },
      timeout: 15000,
    });
    assert.equal(run.status, 3);
    const output = JSON.parse(fs.readFileSync(path.join(root, "result.json")));
    assert.match(output.error, /session exchange failed/i);
    assert.deepEqual(output.checks, []);
    assert.deepEqual(output.cleanup, { stopped: true, removed: true });
    assert.equal(fs.existsSync(fixture.marker + ".unexpected"), false);
    assert.doesNotMatch(
      run.stdout + run.stderr + JSON.stringify(output),
      /owned-test|dsh-auth-|fixture\.signature/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("SIGTERM cancels owned startup and records cancellation after cleanup", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-cancel-"));
  let child;
  try {
    const artifact = fixtureArtifact(root),
      fixture = fixtureDsh(root, { stall: true });
    child = spawn(process.execPath, fixtureArgs(root, artifact), {
      env: {
        ...process.env,
        PATH: fixture.bin + path.delimiter + process.env.PATH,
      },
      stdio: "ignore",
    });
    const end = Date.now() + 10000;
    while (!fs.existsSync(fixture.marker) && Date.now() < end)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(
      fs.existsSync(fixture.marker),
      true,
      "owned startup must actually begin",
    );
    const completed = new Promise((resolve) =>
      child.once("exit", (code, signal) => resolve({ code, signal })),
    );
    child.kill("SIGTERM");
    assert.deepEqual(await completed, { code: 3, signal: null });
    const output = JSON.parse(fs.readFileSync(path.join(root, "result.json")));
    assert.equal(output.status, "error");
    assert.equal(contract.validateFunctionalHealthResult(output).valid, true);
    assert.match(output.error, /cancelled|timed out/i);
    assert.equal(output.cleanup.stopped, true);
    const owned = JSON.parse(fs.readFileSync(fixture.marker));
    assert.equal(fs.existsSync(owned.home), false);
    assert.throws(() => process.kill(owned.pid, 0), { code: "ESRCH" });
  } finally {
    child?.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("real DOM acceptance launches Chrome only in the explicit browser suite and requires its executable", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "dsc-health-browser-gate-"),
  );
  const executable = path.join(root, "chrome");
  const marker = path.join(root, "launched");
  fs.writeFileSync(
    executable,
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(marker)}, 'launched');process.exit(1);`,
    { mode: 0o700 },
  );
  try {
    for (const mode of ["default", "explicit", "missing"]) {
      fs.rmSync(marker, { force: true });
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const out = spawnSync(
        process.execPath,
        [
          "--test",
          "--test-reporter=tap",
          "--test-name-pattern=^(real empty Chrome profile|owned Chrome authenticates)",
          new URL(import.meta.url).pathname,
        ],
        {
          encoding: "utf8",
          timeout: 20000,
          env: {
            ...env,
            DSC_SLOW: mode === "default" ? "" : "1",
            DSC_CHROME:
              mode === "missing" ? path.join(root, "missing") : executable,
          },
        },
      );
      assert.equal(
        out.status,
        mode === "default" ? 0 : 1,
        out.stdout + out.stderr,
      );
      assert.equal(
        fs.existsSync(marker),
        mode === "explicit",
        out.stdout + out.stderr,
      );
      if (mode === "default") assert.match(out.stdout, /# skipped 2/);
      else {
        assert.match(out.stdout, /not ok/);
        assert.match(out.stdout, /# skipped 0/);
      }
      if (mode === "missing")
        assert.match(
          out.stdout,
          /Real Chrome is required for functional health DOM acceptance/,
        );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const chromePath =
  process.env.DSC_CHROME ||
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((p) => fs.existsSync(p));
test(
  "real empty Chrome profile observes missing DOM control and recovery, and blocks redirect navigation",
  { skip: process.env.DSC_SLOW !== "1" },
  async () => {
    assert.ok(
      chromePath && fs.existsSync(chromePath),
      "Real Chrome is required for functional health DOM acceptance",
    );
    assert.equal(typeof runtime.createFunctionalDom, "function");
    let present = true,
      outsideHits = 0;
    const server = http.createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "/outside" });
        res.end();
        return;
      }
      if (req.url === "/outside") outsideHits++;
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        "<!doctype html><body>" +
          (present ? '<button id="healthy-control">Ready</button>' : "") +
          "</body>",
      );
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    let chrome, dom;
    try {
      const { launchChromePipe } = await import("../lib/debugger.mjs");
      chrome = await launchChromePipe(chromePath, { timeoutMs: 5000 });
      const origin = `http://127.0.0.1:${server.address().port}`;
      dom = await runtime.createFunctionalDom(chrome, origin);
      const checks = [
        {
          id: "control",
          type: "dom",
          path: "/",
          selector: "#healthy-control",
          minCount: 1,
          maxCount: 1,
        },
      ];
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "pass",
      );
      present = false;
      const failed = (
        await health.executeFunctionalChecks(checks, { origin, dom })
      )[0];
      assert.equal(failed.status, "failed", failed.evidence.error);
      assert.equal(failed.evidence.count, 0);
      present = true;
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "pass",
      );
      checks[0].path = "/redirect";
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "error",
      );
      assert.equal(outsideHits, 0);
    } finally {
      await dom?.close();
      await chrome?.close();
      await new Promise((r) => server.close(r));
    }
  },
);

test("canonical declaration identity is independent of author key ordering", () => {
  assert.equal(typeof contract.canonicalFunctionalManifest, "function");
  const declaration = {
    schemaVersion: 1,
    artifact: { name: "a", version: "1.0.0", sha256: "a".repeat(64) },
    dshVersion: "0.2.1",
    checks: [{ id: "a", type: "http", path: "/", status: 200 }],
  };
  const reordered = {
    checks: [{ status: 200, path: "/", type: "http", id: "a" }],
    dshVersion: "0.2.1",
    artifact: { sha256: "a".repeat(64), version: "1.0.0", name: "a" },
    schemaVersion: 1,
  };
  assert.equal(
    contract.canonicalFunctionalManifest(declaration),
    contract.canonicalFunctionalManifest(reordered),
  );
  assert.match(
    contract.canonicalFunctionalManifest(declaration),
    /^\{"artifact":/,
  );
});

test("malformed imported evidence is rejected without throwing", () => {
  for (const raw of [
    null,
    {},
    [],
    { ...sampleResult(), checks: "bad" },
    { ...sampleResult(), checks: [null] },
    { ...sampleResult(), cleanup: null },
  ])
    assert.doesNotThrow(() =>
      assert.equal(contract.validateFunctionalHealthResult(raw).valid, false),
    );
});
test("HTTP response budget errors do not poison later healthy checks", async () => {
  let oversized = true;
  const server = http.createServer((req, res) =>
    res.end(oversized ? "x".repeat(65537) : '{"ready":true}'),
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    assert.equal(
      (
        await health.executeFunctionalChecks(declaration().checks, { origin })
      )[0].status,
      "error",
    );
    oversized = false;
    assert.equal(
      (
        await health.executeFunctionalChecks(declaration().checks, { origin })
      )[0].status,
      "pass",
    );
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test(
  "command cancellation retains cleanup failure alongside primary cause and preserves owned files",
  { timeout: 15000 },
  async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "dsc-health-cleanup-fail-"),
    );
    let child, owned;
    try {
      const artifact = fixtureArtifact(root),
        fixture = fixtureDsh(root, { stallVersion: true });
      const preload = path.join(root, "deny-signal.mjs");
      fs.writeFileSync(
        preload,
        "const original=process.kill;process.kill=(pid,signal)=>{if(pid<0 && (signal==='SIGTERM'||signal==='SIGKILL'))throw Object.assign(new Error('fixture denied signal'),{code:'EACCES'});return original(pid,signal);};",
      );
      child = spawn(
        process.execPath,
        ["--import", preload, ...fixtureArgs(root, artifact)],
        {
          env: {
            ...process.env,
            PATH: fixture.bin + path.delimiter + process.env.PATH,
          },
          stdio: "ignore",
        },
      );
      const end = Date.now() + 10000;
      while (!fs.existsSync(fixture.marker) && Date.now() < end)
        await new Promise((r) => setTimeout(r, 20));
      assert.equal(fs.existsSync(fixture.marker), true);
      owned = JSON.parse(fs.readFileSync(fixture.marker));
      const completed = new Promise((r) =>
        child.once("exit", (code) => r(code)),
      );
      child.kill("SIGTERM");
      assert.equal(await completed, 3);
      const result = JSON.parse(
        fs.readFileSync(path.join(root, "result.json")),
      );
      assert.equal(result.status, "error");
      assert.match(result.error, /aborted/i);
      assert.match(result.error, /cleanup/i);
      assert.equal(result.cleanup.stopped, false);
      assert.equal(result.cleanup.removed, false);
      assert.equal(fs.existsSync(owned.home), true);
    } finally {
      if (owned)
        try {
          process.kill(
            process.platform === "win32" ? owned.pid : -owned.pid,
            "SIGKILL",
          );
        } catch {}
      child?.kill("SIGKILL");
      if (owned)
        fs.rmSync(path.dirname(owned.home), { recursive: true, force: true });
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

function tarHeader(name, size, type = "0") {
  const h = Buffer.alloc(512);
  h.write(name);
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write("00000000000\0", 136);
  h.fill(32, 148, 156);
  h.write(type, 156);
  h.write("ustar\0", 257);
  h.write("00", 263);
  h.write(
    [...h]
      .reduce((sum, b) => sum + b, 0)
      .toString(8)
      .padStart(6, "0") + "\0 ",
    148,
  );
  return h;
}
function writeFixtureTar(root, entries) {
  const blocks = entries.flatMap(
    ({ name, body = Buffer.alloc(0), type = "0" }) => {
      body = Buffer.from(body);
      return [
        tarHeader(name, body.length, type),
        body,
        Buffer.alloc((512 - (body.length % 512)) % 512),
      ];
    },
  );
  const bytes = gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
  const file = path.join(root, "crafted.tgz");
  fs.writeFileSync(file, bytes);
  return {
    file,
    expected: {
      name: "@health/fixture",
      version: "1.0.0",
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}
test("artifact verifier rejects PAX identity overrides and unsupported tar semantics before execution", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-tar-"));
  const pkg = { name: "@health/fixture", version: "1.0.0" };
  try {
    // A valid local PAX record changes the following raw other.json into the effective package.json.
    const pax = "29 path=package/package.json\n";
    for (const entries of [
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "PaxHeader/other", type: "x", body: pax },
        {
          name: "package/other.json",
          body: JSON.stringify({ ...pkg, version: "9.0.0" }),
        },
      ],
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "package/link", type: "2" },
      ],
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "package/../outside", body: "x" },
      ],
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "package//package.json", body: JSON.stringify(pkg) },
      ],
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "package/package.json", body: JSON.stringify(pkg) },
      ],
      [
        { name: "package/package.json", body: JSON.stringify(pkg) },
        { name: "././@LongLink", type: "L", body: "package/package.json" },
      ],
    ]) {
      const artifact = writeFixtureTar(root, entries);
      assert.throws(
        () =>
          runtime.verifyFunctionalArtifact(artifact.file, artifact.expected),
        /tar|artifact|identity|path|Unsupported|duplicate/i,
      );
    }
    const artifact = writeFixtureTar(root, [
      { name: "package/package.json", body: JSON.stringify(pkg) },
    ]);
    assert.doesNotThrow(() =>
      runtime.verifyFunctionalArtifact(artifact.file, artifact.expected),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("early failure evidence remains importable without pretending unrun checks passed", () => {
  const result = sampleResult();
  result.status = "error";
  result.checks = [];
  result.error = "Installed DSH version differs from declaration";
  assert.equal(contract.validateFunctionalHealthResult(result).valid, true);
  const missing = sampleResult();
  missing.checks = [];
  assert.equal(contract.validateFunctionalHealthResult(missing).valid, false);
});

test(
  "review rejects FIFO, symlink and oversized manifest files before reading or running",
  { skip: process.platform === "win32" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-input-"));
    try {
      const normal = path.join(root, "normal.json");
      fs.writeFileSync(normal, JSON.stringify(declaration()));
      const fifo = path.join(root, "fifo.json");
      assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
      const symlink = path.join(root, "symlink.json");
      fs.symlinkSync(normal, symlink);
      const large = path.join(root, "large.json");
      fs.writeFileSync(large, Buffer.alloc(65537, 32));
      for (const file of [fifo, symlink, large]) {
        const invoked = spawnSync(
          process.execPath,
          [
            "tools/functional-health.mjs",
            "--manifest",
            file,
            "--artifact",
            path.join(root, "unused.tgz"),
          ],
          { encoding: "utf8", timeout: 1500 },
        );
        assert.equal(
          invoked.error,
          undefined,
          `${path.basename(file)} must fail promptly without blocking: ${invoked.error}`,
        );
        assert.equal(invoked.status, 3);
        assert.match(invoked.stderr, /regular|symlink|budget/i);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
test("ordinary npm pack artifact remains accepted by the conservative tar verifier", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-npm-tar-"));
  try {
    const source = path.join(root, "source");
    fs.mkdirSync(source);
    fs.writeFileSync(
      path.join(source, "package.json"),
      JSON.stringify({ name: "@health/fixture", version: "1.0.0" }),
    );
    fs.writeFileSync(
      path.join(source, "index.js"),
      "export function apply(){}",
    );
    const packed = spawnSync(
      "npm",
      [
        "pack",
        source,
        "--ignore-scripts",
        "--silent",
        "--cache",
        path.join(root, "cache"),
        "--pack-destination",
        root,
      ],
      { encoding: "utf8", timeout: 15000 },
    );
    assert.equal(packed.status, 0, packed.stderr);
    const file = path.join(root, packed.stdout.trim().split("\n").at(-1)),
      sha256 = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    assert.doesNotThrow(() =>
      runtime.verifyFunctionalArtifact(file, {
        name: "@health/fixture",
        version: "1.0.0",
        sha256,
      }),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("actual DSH version early failure emits valid importable error evidence", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-health-early-fail-"));
  try {
    const artifact = fixtureArtifact(root),
      fixture = fixtureDsh(root);
    const executable = path.join(fixture.bin, "dsh");
    fs.writeFileSync(
      executable,
      fs
        .readFileSync(executable, "utf8")
        .replace("console.log('0.2.1-rc.2')", "console.log('0.0.1')"),
      { mode: 0o700 },
    );
    const invoked = spawnSync(process.execPath, fixtureArgs(root, artifact), {
      env: {
        ...process.env,
        PATH: fixture.bin + path.delimiter + process.env.PATH,
      },
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(invoked.status, 3, invoked.stderr);
    const result = JSON.parse(fs.readFileSync(path.join(root, "result.json")));
    assert.equal(result.status, "error");
    assert.deepEqual(result.checks, []);
    assert.match(result.error, /DSH version/);
    assert.equal(result.cleanup.stopped, true);
    assert.equal(result.cleanup.removed, true);
    assert.equal(contract.validateFunctionalHealthResult(result).valid, true);
    assert.equal(fs.existsSync(fixture.marker), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("functional failures do not retain credentials or accept two authentication modes", async () => {
  const origin = "http://127.0.0.1:8014";
  const cookie = "dsh-auth-owned=v2.private.signature";
  const checks = [
    {
      id: "status",
      type: "dom",
      path: "/",
      selector: "main",
      minCount: 1,
      maxCount: 1,
    },
  ];
  await assert.rejects(
    health.executeFunctionalChecks(checks, { origin, cookie, token: "unused" }),
    /ambiguous/i,
  );
  const [failed] = await health.executeFunctionalChecks(checks, {
    origin,
    cookie,
    dom: {
      count() {
        throw Error("Cookie: " + cookie + " /?token=hidden Bearer unused");
      },
    },
  });
  assert.equal(failed.status, "error");
  assert.doesNotMatch(
    JSON.stringify(failed),
    /private|signature|hidden|unused|dsh-auth-/,
  );
});

test(
  "owned Chrome authenticates scoped GETs without duplicate credentials, query login or redirects",
  { skip: process.env.DSC_SLOW !== "1" },
  async () => {
    assert.ok(
      chromePath && fs.existsSync(chromePath),
      "Real Chrome is required for functional health DOM acceptance",
    );
    const cookie = "dsh-auth-owned=v2.browser.signature";
    let queryLogins = 0,
      externalHits = 0;
    const external = http.createServer((req, res) => {
      externalHits++;
      res.end("outside");
    });
    await new Promise((r) => external.listen(0, "127.0.0.1", r));
    const outside = `http://127.0.0.1:${external.address().port}`;
    const server = http.createServer((req, res) => {
      if (req.url.includes("?token=")) {
        queryLogins++;
        res.writeHead(302, { location: "/" });
        res.end();
        return;
      }
      const authenticated =
        req.url === "/"
          ? req.headers.authorization === "Bearer owned-token"
          : req.headers.cookie === cookie &&
            !req.headers.authorization &&
            !req.headers["x-dsh-compat-request"] &&
            req.rawHeaders.filter(
              (v, i) => i % 2 === 0 && v.toLowerCase() === "cookie",
            ).length === 1;
      if (!authenticated || req.url.startsWith("/status/")) {
        res.writeHead(authenticated ? Number(req.url.slice(8)) : 401, {
          "content-type": "text/html",
        });
        res.end("<!doctype html><title>Empty</title>");
        return;
      }
      if (req.url === "/external") {
        res.writeHead(302, { location: outside + "/leak" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        '<!doctype html><body><button id="healthy-control">Ready</button></body>',
      );
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    let chrome, dom;
    try {
      const { launchChromePipe } = await import("../lib/debugger.mjs");
      chrome = await launchChromePipe(chromePath, { timeoutMs: 5000 });
      const origin = `http://127.0.0.1:${server.address().port}`;
      dom = await runtime.createFunctionalDom(chrome, origin, {
        token: "owned-token",
      });
      const checks = [
        {
          id: "control",
          type: "dom",
          path: "/",
          selector: "#healthy-control",
          minCount: 1,
          maxCount: 1,
        },
      ];
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "pass",
      );
      assert.equal(queryLogins, 0);
      await dom.close();
      await chrome.send("Network.setCookie", {
        url: origin + "/",
        name: "ambient",
        value: "ignore",
      });
      await chrome.send("Network.setExtraHTTPHeaders", {
        headers: { Authorization: "Bearer stale", "X-DSH-Compat-Request": "1" },
      });
      dom = await runtime.createFunctionalDom(chrome, origin, { cookie });
      checks[0].path = "/signed";
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "pass",
      );
      const jar = await chrome.send("Network.getCookies", {
        urls: [origin + "/", outside + "/"],
      });
      assert.equal(
        jar.cookies.some((c) => c.name === "dsh-auth-owned"),
        false,
      );
      // The local test page must not turn an observation into a write.
      const blocked = await chrome.send("Runtime.evaluate", {
        expression:
          "fetch('/would-write',{method:'POST'}).then(()=>false,()=>true)",
        awaitPromise: true,
        returnByValue: true,
      });
      assert.equal(blocked.result.value, true);
      for (const status of [200, 401, 403, 404, 503]) {
        const [empty] = await health.executeFunctionalChecks(
          [
            {
              ...checks[0],
              path: "/status/" + status,
              minCount: 0,
              maxCount: 0,
            },
          ],
          { origin, dom },
        );
        assert.equal(
          empty.status,
          status === 200 ? "pass" : "error",
          "empty DOM with HTTP " + status,
        );
      }
      checks[0].path = "/external";
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "error",
      );
      assert.equal(externalHits, 0);
      checks[0].path = "/signed";
      assert.equal(
        (await health.executeFunctionalChecks(checks, { origin, dom }))[0]
          .status,
        "pass",
      );
      assert.equal(queryLogins, 0);
    } finally {
      await dom?.close();
      await chrome?.close();
      await new Promise((r) => server.close(r));
      await new Promise((r) => external.close(r));
    }
  },
);

test("HTTP distinguishes transport failures, timeouts and invalid response assertions without leaking bodies", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/slow") return;
    if (req.url === "/drop") return req.socket.destroy();
    if (req.url === "/partial") {
      res.writeHead(200, { "Content-Length": "99" });
      res.write("x");
      setTimeout(() => res.destroy(), 30);
      return;
    }
    if (req.url === "/down") res.statusCode = 503;
    res.end(
      { "/bad": "private-body", "/missing": "{}", "/wrong": '{"ready":false}' }[
        req.url
      ] ?? '{"ready":true}',
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const rows = await health.executeFunctionalChecks(
      ["slow", "drop", "partial", "bad", "missing", "wrong", "down", "ok"].map(
        (id) => ({ ...declaration().checks[0], id, path: "/" + id }),
      ),
      { origin: "http://127.0.0.1:" + server.address().port },
    );
    assert.deepEqual(
      rows.map(({ evidence: e }) => e.error ?? e.reason ?? "pass"),
      [
        "HTTP request timed out",
        "HTTP request failed",
        "Incomplete HTTP response",
        "invalid-json",
        "missing-pointer",
        "unexpected-value",
        "service-unavailable",
        "pass",
      ],
    );
    assert.doesNotMatch(JSON.stringify(rows), /private-body/);
    for (const row of rows.slice(3)) {
      const result = sampleResult();
      result.checks = [{ ...row, id: "ready" }];
      if (row.status === "failed") result.status = "tested-failed";
      assert.equal(contract.validateFunctionalHealthResult(result).valid, true);
      result.checks[0].evidence.reason = "render-error";
      assert.equal(
        contract.validateFunctionalHealthResult(result).valid,
        false,
      );
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("enhanced DOM imports require matching availability and page evidence", () => {
  const r = sampleResult();
  r.declaration.checks = [
    {
      type: "dom",
      id: "control",
      path: "/",
      selector: "button",
      minCount: 1,
      maxCount: 1,
      requireAvailable: true,
      readySelector: "main",
    },
  ];
  const evidence = {
    count: 1,
    availableCount: 1,
    pageState: "ready",
    elapsedMs: 5,
  };
  r.checks = [{ id: "control", type: "dom", status: "pass", evidence }];
  assert.equal(contract.validateFunctionalHealthResult(r).valid, true);
  for (const bad of [
    { availableCount: 0 },
    { availableCount: 2 },
    { pageState: "loading-timeout" },
    { pageState: "render-error" },
    { availableCount: undefined },
  ]) {
    const copy = structuredClone(r);
    Object.assign(copy.checks[0].evidence, bad);
    assert.equal(contract.validateFunctionalHealthResult(copy).valid, false);
  }
  for (const bad of [
    { readySelector: "a; alert(1)" },
    { errorSelector: " " },
    { requireAvailable: "yes" },
  ]) {
    const copy = structuredClone(r.declaration);
    Object.assign(copy.checks[0], bad);
    assert.equal(contract.validateFunctionalManifest(copy).valid, false);
  }
});

test(
  "owned Chrome rechecks readiness and control availability on each new document",
  { skip: process.env.DSC_SLOW !== "1" },
  async () => {
    const pages = [
      '<script>setTimeout(()=>document.body.innerHTML="<main><button>Ok</button></main>",150)</script>',
      "<main></main>",
      '<main><button disabled>Disabled</button><button hidden>Hidden</button><div inert><button>Inert</button></div><button aria-disabled="true">Blocked</button></main>',
      "<aside>Render failed</aside>",
      "<div>Loading</div>",
      "<main><button>Recovered</button></main>",
    ];
    const server = http.createServer((req, res) => {
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Cache-Control": "no-store",
      });
      res.end(
        "<!doctype html><body>" +
          (req.url === "/" ? pages.shift() : "") +
          "</body>",
      );
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    let chrome, dom;
    try {
      const { launchChromePipe } = await import("../lib/debugger.mjs");
      chrome = await launchChromePipe(chromePath, { timeoutMs: 5000 });
      const origin = "http://127.0.0.1:" + server.address().port;
      dom = await runtime.createFunctionalDom(chrome, origin);
      const rows = await health.executeFunctionalChecks(
        pages.map((_, i) => ({
          type: "dom",
          id: "control" + i,
          path: "/",
          selector: "button",
          minCount: 1,
          maxCount: 4,
          requireAvailable: true,
          readySelector: "main",
          errorSelector: "aside",
        })),
        { origin, dom },
      );
      assert.deepEqual(
        rows.map((r) => r.evidence.reason ?? r.evidence.error ?? r.status),
        [
          "pass",
          "missing-control",
          "unavailable-control",
          "render-error",
          "loading-timeout",
          "pass",
        ],
      );
      assert.equal(rows[2].evidence.availableCount, 0);
    } finally {
      await dom?.close();
      await chrome?.close();
      server.closeAllConnections();
      server.close();
    }
  },
);
