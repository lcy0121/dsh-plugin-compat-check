// Trusted unpacked Desktop dsh/ and private React/jsdom. Append bash for rc.3–5 replay.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const [host, deps] = process.argv.slice(2).map((p) => path.resolve(p));
const req = createRequire(path.join(host, "package.json"));
const ui = createRequire(path.join(deps, "package.json"));
const pkg = (id) => path.join(host, "node_modules/@deepseek-ai", id);
const load = (id) => import(pathToFileURL(req.resolve("@deepseek-ai/" + id)));
const replayBash = process.argv[4] === "bash";
assert(process.argv.length === 4 || (process.argv.length === 5 && replayBash));
const version = JSON.parse(
  fs.readFileSync(path.join(pkg("dsh-client-ui-tool"), "package.json")),
).version;
assert(
  replayBash
    ? ["0.3.0-rc.3", "0.3.0-rc.4", "0.3.0-rc.5"].includes(version)
    : version === "0.3.0-rc.5",
);
const { JSDOM } = ui("jsdom");
const dom = new JSDOM('<!doctype html><div id="root"></div>', {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
globalThis.window = dom.window;
globalThis.requestAnimationFrame = window.requestAnimationFrame;
globalThis.cancelAnimationFrame = window.cancelAnimationFrame;
globalThis.document = window.document;
const React = ui("react"),
  { createRoot } = ui("react-dom/client"),
  { flushSync } = ui("react-dom");
const hashes = {};
const expected = {
  "dsh-client-ui-primitives":
    "19f7b21ad48e650719c2e3a892026b7f20ea4feaac289f3c472fc2b45282ff8e",
  "dsh-client-ui-tool": {
    "0.3.0-rc.3":
      "c007e9bbdad9bcd65a240553e666fa9eaffd060d54c0ecdc19a7f9bc7befb0ce",
    "0.3.0-rc.4":
      "bc5e93883992dccae96e3d7849af95ba6f7183276b2c402c5a08b18f2758fa9a",
    "0.3.0-rc.5":
      "0c6224f75e705a0b3aa0c137a754d9ac8684b63f03c4aa188f9f955cca39aabe",
  }[version],
};
function bundle(id, dependencies) {
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(pkg(id), "package.json"))).version,
    version,
  );
  const source = fs.readFileSync(path.join(pkg(id), "lib/client.js"), "utf8");
  hashes[id] = createHash("sha256").update(source).digest("hex");
  assert.equal(hashes[id], expected[id], id);
  const chunks = new Map();
  window.__ModuleLoader__ = {
    load: ({ chunk, factory }) => chunks.set(chunk ?? "main", factory),
  };
  // Expose the shipped row without replacing its rendering or classification logic.
  const code =
    id === "dsh-client-ui-tool"
      ? source.replace(
          "exports.apply=apply;",
          "exports.BashRow=BashRow;exports.apply=apply;",
        )
      : source;
  Function("window", code)(window);
  const cache = new Map();
  function get(key) {
    if (!cache.has(key))
      cache.set(
        key,
        chunks.get(key)((name) =>
          name.startsWith("./")
            ? get(name.slice(2))
            : (dependencies[name] ?? ui(name)),
        ),
      );
    return cache.get(key);
  }
  return get("main");
}
const primitives = bundle("dsh-client-ui-primitives", {
  "@deepseek-ai/dsh-client-store": {},
});
const { BashRow } = bundle("dsh-client-ui-tool", {
  "@deepseek-ai/dsh-client-ui-primitives/client": primitives,
});
const el = document.querySelector("#root");
async function display(name, args, kind, execute, mode) {
  const root = createRoot(el);
  const call = {
    name,
    args,
    argsRaw: JSON.stringify(args),
    phase: "start",
    callId: mode,
  };

  const render = (value) =>
    flushSync(() =>
      root.render(
        React.createElement(BashRow, {
          toolName: name,
          block: {
            ...value,
            args: { text: (key) => JSON.parse(value.argsRaw)[key] },
          },
          sessionId: "probe",
          useSessions: (fn) => fn({ byId: {} }),
          useDisclosure: () => ({ expanded: true, toggle() {} }),
          t: (key, params) => key + JSON.stringify(params ?? {}),
        }),
      ),
    );
  try {
    if (mode === "live") {
      render(call);
      assert(el.querySelector('[data-state="running"]'));
    }
    const result = await execute();
    assert.equal(result.isError, false, JSON.stringify(result.error));
    assert.equal(
      result.value.kind,
      ["success", "failure"].includes(kind) ? "foreground" : kind,
    );
    if (!replayBash) assert(path.isAbsolute(result.meta.cwd));
    const block = {
      ...call,
      kind: "tool",
      call,
      meta: result.meta,
      content: result.content,
      isError: false,
    };
    render(mode === "live" ? block : JSON.parse(JSON.stringify(block)));
    const text = el.textContent,
      terminal = el.querySelector("[data-terminal]");
    assert(el.querySelector('[data-sample="bash"]'));
    assert(!el.querySelector('[data-state="running"]'));
    if (replayBash) {
      const classified =
        version !== "0.3.0-rc.3" && path.isAbsolute(result.meta?.cwd ?? "");
      assert.equal(Boolean(terminal), classified);
      if (!classified) {
        assert(text.includes(result.content[0].text));
        assert.doesNotMatch(text, /terminal\.(done|exitCode|failed)/);
        return result;
      }
    }
    assert.equal(
      el.querySelector('[data-sample="bash"]').dataset.state,
      kind === "failure" ? "error" : "ok",
    );
    if (kind === "success" || kind === "failure") {
      assert(terminal);
      assert.equal(result.value.exitCode, kind === "success" ? 0 : 3);
      assert(
        text.includes(
          kind === "success" ? "terminal.done" : 'terminal.exitCode{"code":3}',
        ),
      );
      assert(
        terminal
          .querySelector("[data-terminal-prompt]")
          .textContent.includes(path.basename(result.meta.cwd)),
      );
    } else {
      assert.doesNotMatch(text, /terminal\.(done|exitCode|failed)|exit code/i);
      const id = result.value.jobId;
      assert(id && result.content[0].text.includes(id));
      if (kind === "promoted") {
        assert.equal(terminal, null);
        assert(
          result.content[0].text.startsWith("READY\n[still running after "),
        );
        assert(text.includes("row.output{}" + result.content[0].text));
      }
      console.log(
        JSON.stringify({ name, kind, mode, jobIdVisible: text.includes(id) }),
      );
    }
    return result;
  } finally {
    root.unmount();
  }
}
async function replay() {
  // Historical blocks carry output and metadata, without the runtime value.
  // Vary only recorded cwd; a missing description alone cannot prove one-shot execution.
  for (const cwd of [process.cwd(), undefined, "relative"]) {
    const content = [{ type: "text", text: "READY\n[exit code: 3]" }];
    await display(
      "bash",
      { command: "echo READY; exit 3" },
      "failure",
      () => ({
        value: { kind: "foreground", exitCode: 3 },
        meta: cwd ? { cwd } : undefined,
        content,
        isError: false,
      }),
      "history",
    );
  }
  const jobId = "bash-1234";
  await display(
    "bash",
    { command: "echo READY", run_in_background: true },
    "background",
    () => ({
      value: { kind: "background", jobId },
      meta: { cwd: process.cwd() },
      content: [{ type: "text", text: "started background job " + jobId }],
      isError: false,
    }),
    "history",
  );
  console.log(JSON.stringify({ version, hashes, views: 4 }));
}
async function live() {
  const { Context } = await load("cordis");
  const { ToolStep } = await load("dsh-tools/pipeline");
  for (const name of ["bash", "pwsh"]) {
    assert.equal(
      JSON.parse(
        fs.readFileSync(path.join(pkg("dsh-tool-" + name), "package.json")),
      ).version,
      version,
    );
    const ctx = new Context();
    try {
      ctx.provide("workingDirectory", {
        get: () => process.cwd(),
        ensure: async () => process.cwd(),
      });
      for (const id of [
        "session-data-persisted",
        "session-projection",
        "system-prompt",
        "tools",
        "tool-registry-native",
        "jobs-local",
        "subprocess-local",
        "shell-env",
      ]) {
        const m = await load("dsh-" + id);
        await ctx.plugin(m.default ?? m);
      }
      const executor = await load("dsh-" + name + "-local");
      await ctx.plugin(executor.default ?? executor.PwshLocalExecutor, {
        timeoutMs: 15000,
        graceMs: 200,
      });
      await ctx.plugin(await load("dsh-tool-" + name), {
        enableRunInBackground: true,
        promoteOnTimeout: true,
      });
      const agent = {
        ctx,
        id: "probe",
        session: {
          id: "probe",
          header: { cwd: process.cwd() },
          seq: 0,
          head: 0,
          length: 0,
          snapshotEvents() {
            return [];
          },
          append() {},
        },
      };
      ctx.provide("agents", {
        get: (id) => (id === agent.id ? agent : undefined),
      });
      await ctx.plugin(await load("dsh-tool-jobs"));
      for (const kind of ["success", "failure", "background", "promoted"]) {
        const args = {
          command:
            (name === "bash" ? "echo READY" : "Write-Output READY") +
            (kind === "failure"
              ? "; exit 3"
              : kind === "promoted"
                ? name === "bash"
                  ? "; sleep 3"
                  : "; Start-Sleep 3"
                : ""),
          ...(kind === "background" ? { run_in_background: true } : {}),
          ...(kind === "promoted" ? { timeoutMs: 1500 } : {}),
        };
        const toolStep = ToolStep.capture(ctx.tools, agent);
        const execute = async () => {
          const { results } = await ctx.tools.execute({
            agent,
            toolStep,
            calls: [{ id: kind, name, arguments: JSON.stringify(args) }],
            signal: AbortSignal.timeout(15000),
          });
          return results[0].result;
        };
        const result = await display(name, args, kind, execute, "live");
        await display(name, args, kind, () => result, "history");
      }
    } finally {
      await ctx.fiber.dispose();
    }
  }
  console.log(JSON.stringify({ version, hashes, commands: 8, views: 16 }));
}
try {
  if (replayBash) await replay();
  else await live();
} finally {
  dom.window.close();
}
