// Run as a standalone process: umask is process-wide. Only load a trusted npm prefix.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

assert.notEqual(process.platform, "win32", "Requires a POSIX workspace");
assert.equal(
  process.argv.length,
  3,
  "Usage: node tools/rc402-permissions.mjs <npm prefix>",
);
const prefix = fs.realpathSync(process.argv[2]);
const req = createRequire(path.join(prefix, "package.json"));
const version = "0.4.0-rc.2";
async function load(name) {
  const id = "@deepseek-ai/" + name;
  const file = req.resolve(id);
  assert(file.startsWith(prefix + path.sep));
  if (name.startsWith("dsh-")) {
    const pkg = path.join(
      prefix,
      "node_modules",
      id.split("/").slice(0, 2).join("/"),
      "package.json",
    );
    assert.equal(JSON.parse(fs.readFileSync(pkg, "utf8")).version, version);
  }
  return import(pathToFileURL(file));
}

const { Context } = await load("cordis");
const { ToolStep } = await load("dsh-tools/pipeline");
const mode = (file) => fs.statSync(file).mode & 0o777;
const rows = [];
for (const mask of [0o022, 0o077]) {
  const cwd = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "dsc-permissions-")),
  );
  const ctx = new Context();
  const previous = process.umask(mask);
  try {
    ctx.provide("workingDirectory", {
      get: () => cwd,
      ensure: async () => cwd,
    });
    for (const name of [
      "session-data-persisted",
      "session-projection",
      "system-prompt",
      "tools",
      "tool-registry-native",
      "fs-local",
    ]) {
      const plugin = await load("dsh-" + name);
      await ctx.plugin(
        plugin.default ?? plugin,
        name === "fs-local" ? { cwd } : {},
      );
    }
    await ctx.plugin(await load("dsh-tool-fs"), {
      read: false,
      readImage: false,
      edit: false,
      applyPatch: true,
    });
    let stages = 0;
    ctx.fs.internals.inspectTemp = ({ stagingDir, tempPath }) => {
      assert.equal(mode(stagingDir), 0o700);
      assert.equal(mode(tempPath), 0o600);
      assert(fs.statSync(tempPath).size > 0);
      stages++;
    };
    const agent = {
      ctx,
      id: "mode",
      session: {
        id: "mode",
        header: { cwd },
        seq: 0,
        head: 0,
        length: 0,
        snapshotEvents: () => [],
        append() {},
      },
    };
    const signal = AbortSignal.timeout(15000);
    let call = 0;
    async function invoke(name, args) {
      const { results } = await ctx.tools.execute({
        agent,
        toolStep: ToolStep.capture(ctx.tools, agent),
        calls: [
          { id: "local-" + ++call, name, arguments: JSON.stringify(args) },
        ],
        signal,
      });
      const result = results[0].result;
      assert.equal(result.isError, false, JSON.stringify(result.error));
    }
    const file = path.join(cwd, "write.txt"),
      patch = path.join(cwd, "patch.txt"),
      binary = path.join(cwd, "bytes.bin");
    const write = (content) => invoke("write", { file_path: file, content });
    const apply = (input) =>
      invoke("apply_patch", {
        input: "*** Begin Patch\n" + input + "\n*** End Patch",
      });
    await write("before\n");
    await apply("*** Add File: patch.txt\n+before");
    const created = [mode(file), mode(patch)];
    for (const p of [file, patch]) {
      assert.equal(fs.readFileSync(p, "utf8"), "before\n");
      fs.chmodSync(p, 0o640);
    }
    await write("after\n");
    await apply("*** Update File: patch.txt\n@@\n-before\n+after");
    for (const p of [file, patch]) {
      assert.equal(fs.readFileSync(p, "utf8"), "after\n");
      assert.equal(mode(p), 0o640);
    }
    await ctx.fs.writeBytes(
      await ctx.fs.resolve(binary),
      new Uint8Array([0, 1]),
    );
    assert.equal(mode(binary), 0o600);
    assert.equal(stages, 5);
    assert.deepEqual(fs.readdirSync(cwd).sort(), [
      "bytes.bin",
      "patch.txt",
      "write.txt",
    ]);
    assert.deepEqual(created, [0o644 & ~mask, 0o644 & ~mask]);
    rows.push({
      umask: mask.toString(8).padStart(4, "0"),
      write: created[0].toString(8).padStart(4, "0"),
      apply_patch: created[1].toString(8).padStart(4, "0"),
      overwrite: "0640",
      binary: "0600",
      privateStages: stages,
    });
  } finally {
    process.umask(previous);
    try {
      await ctx.fiber.dispose();
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }
}
console.log(JSON.stringify({ version, rows, cleaned: true, ok: true }));
