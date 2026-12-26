// Run via stdin from an isolated Desktop dsh directory. See docs/maintaining.md.
import assert from "node:assert/strict";
import fs from "node:fs";
// Append "bash" after native/ptc to exercise the earlier Bash transition.
const shell = process.argv[3] ?? "pwsh";
assert(["bash", "pwsh"].includes(shell));
const bash = shell === "bash";
const version = JSON.parse(
  fs.readFileSync(
    "node_modules/@deepseek-ai/dsh-tool-" + shell + "/package.json",
  ),
).version;
const versions = bash
  ? ["0.3.0-rc.3", "0.3.0-rc.4", "0.3.0-rc.5"]
  : ["0.3.0-rc.4", "0.3.0-rc.5"];
assert(versions.includes(version));
for (const id of ["tools", "tool-registry-ptc", shell + "-local"]) {
  assert.equal(
    JSON.parse(
      fs.readFileSync("node_modules/@deepseek-ai/dsh-" + id + "/package.json"),
    ).version,
    version,
  );
}
assert(["native", "ptc"].includes(process.argv[2]));
import { Context } from "@deepseek-ai/cordis";
import { ToolStep } from "@deepseek-ai/dsh-tools/pipeline";
import { PtcToolRegistry } from "@deepseek-ai/dsh-tool-registry-ptc";
const executor = await import("@deepseek-ai/dsh-" + shell + "-local");
const ctx = new Context(),
  ptc = process.argv[2] === "ptc";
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
    "subprocess-local",
    "shell-env",
    ...(ptc
      ? ["fs-local", "sandbox-policy", "sandbox-local", "ptc-runtime-node"]
      : ["tool-registry-native"]),
  ]) {
    const m = await import("@deepseek-ai/dsh-" + id);
    await ctx.plugin(m.default ?? m);
  }
  const registry =
    ptc && new PtcToolRegistry(ctx, { name: "run_code", config: {} });
  if (ptc) registry.mountRoot();
  await ctx.plugin(
    bash ? executor.LocalBashExecutor : executor.PwshLocalExecutor,
    { timeoutMs: 15000, graceMs: 200 },
  );
  await ctx.plugin(await import("@deepseek-ai/dsh-tool-" + shell), {
    enableRunInBackground: false,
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
  const tool = ptc
    ? registry
        .bindings(agent, ToolStep.capture(ctx.tools, agent))
        .find((t) => t.name === shell)
    : ctx.tools.get(shell);
  assert(tool, "One-shot " + shell + " unavailable in this registry");
  assert.deepEqual(tool.parameters.required, ["description", "command"]);
  let i = 0;
  const command = bash ? "echo 321" : "Write-Output 321";
  for (const args of [
    { command, description: "ok" },
    { command },
    { command, description: "" },
    { command, description: " " },
    { command, description: null },
    { command, description: 7 },
    { description: "ok" },
  ]) {
    const toolStep = ToolStep.capture(ctx.tools, agent);
    if (ptc)
      assert.deepEqual(
        toolStep.declarations.find((t) => t.name === "run_code")?.parameters
          .required,
        ["code", "description"],
      );
    const block = {
      id: "case" + ++i,
      name: ptc ? "run_code" : shell,
      arguments: JSON.stringify(
        ptc
          ? {
              description: "probe",
              code:
                "inspect(JSON.stringify(await tools." +
                shell +
                "(" +
                JSON.stringify(args) +
                ")));",
            }
          : args,
      ),
    };
    const res = await ctx.tools.execute({
      agent,
      toolStep,
      calls: [block],
      signal: AbortSignal.timeout(20000),
    });
    const result = res.results[0].result;
    const saved = JSON.parse(JSON.stringify(args));
    const accepted = i === 1 || (i === 2 && version !== versions[0]);
    assert.equal(result.isError, !accepted, JSON.stringify(result.error));
    if (accepted) assert.match(result.content[0].text, /321/);
    else assert.match(result.error.message, /invalid arguments/);
    const card = accepted || i === 3 || i === 4 ? "terminal" : undefined;
    assert.equal(tool.presentCall(saved)?.card, card);
    assert.equal(
      tool.presentResult(saved, {
        content: [{ type: "text", text: "321" }],
        isError: false,
      })?.card,
      card,
    );
  }
  if (ptc) {
    const { results } = await ctx.tools.execute({
      agent,
      toolStep: ToolStep.capture(ctx.tools, agent),
      calls: [
        {
          id: "outer",
          name: "run_code",
          arguments: JSON.stringify({ code: "inspect(321);" }),
        },
      ],
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(results[0].result.isError, true);
    assert.match(
      results[0].result.error.message,
      /missing required property "description"/,
    );
  }
  console.log(
    JSON.stringify({
      version,
      shell,
      mode: process.argv[2],
      cases: i,
      outerOmissionRejected: ptc || undefined,
    }),
  );
} finally {
  await ctx.fiber.dispose();
}
