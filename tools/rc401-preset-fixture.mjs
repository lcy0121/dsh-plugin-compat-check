/** Probe shipped registries inside a private profile, without model traffic. */
import assert from "node:assert/strict";
import { runFixture } from "./rc401-fixture.mjs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { invokeOwnedTool } from "./owned-tool-invocation.mjs";
export const inject = [
  "loader",
  "tools",
  "agents",
  "agentPresets",
  "ptcRuntime",
];
const name = "compat_check";
// A constant capability flag alone does not prove that run_code keeps the
// same owner between turns. Use only a disposable, unprivileged local value.
async function scopedRepl(ctx, agent, ToolStep) {
  for (const [id, code, expected] of [
    ["define", "const localProbeValue = 40; inspect(localProbeValue);", "40"],
    ["read", "inspect(localProbeValue + 2);", "42"],
  ]) {
    const { results } = await ctx.tools.execute({
      agent,
      toolStep: ToolStep.capture(ctx.tools, agent),
      signal: AbortSignal.timeout(30000),
      calls: [
        {
          id,
          name: "run_code",
          arguments: JSON.stringify({ description: "Owned state probe", code }),
        },
      ],
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].callId, id);
    const { result } = results[0];
    assert.equal(result.isError, false, result.error?.message);
    assert.deepEqual(
      result.value.logs.map((line) => line.trimEnd()),
      [expected],
    );
  }
}
async function probe(ctx, { hostModule, hostVersion, cwd }) {
  const { ToolStep } = await import(
    pathToFileURL(
      createRequire(hostModule).resolve("@deepseek-ai/dsh-tools/pipeline"),
    ).href
  );
  const rows = {};
  for (const preset of ["chat", "standard", "ptc"]) {
    const sessionId = "owned-401-" + preset;
    const handle = await ctx.agents.create({
      sessionId,
      meta: { cwd, agentPreset: preset },
      async setup(scope) {
        assert.equal((await ctx.agentPresets.mount(scope, preset)).id, preset);
      },
    });
    try {
      const agent = handle.agent;
      assert.equal(ctx.agents.get(sessionId), agent);
      const toolStep = ToolStep.capture(ctx.tools, agent);
      const names = toolStep.declarations.map((row) => row.name);
      assert(!names.includes("workflow") && !names.includes("ralph"));
      if (preset === "chat") {
        assert(!names.includes(name));
        const id = "chat-denied";
        const { results } = await ctx.tools.execute({
          agent,
          toolStep,
          signal: AbortSignal.timeout(30000),
          calls: [{ id, name, arguments: "{}" }],
        });
        assert.equal(results.length, 1);
        assert.equal(results[0].callId, id);
        assert.equal(results[0].result.isError, true);
        assert.equal(results[0].result.error.info.code, "UNKNOWN_TOOL");
        rows.chat = { exposed: false, rejected: "UNKNOWN_TOOL" };
        continue;
      }
      if (preset === "ptc") {
        assert.deepEqual(names, ["run_code"]);
        assert.equal(ctx.ptcRuntime.retainsState, true);
        await scopedRepl(ctx, agent, ToolStep);
      } else assert(names.includes(name));
      const run = (key, args) =>
        invokeOwnedTool({
          tools: ctx.tools,
          hostVersion,
          ToolStep,
          agent,
          name,
          callId: preset + "-" + key,
          arguments: args,
          signal: AbortSignal.timeout(35000),
        });
      const normal = await run("normal", {});
      assert.equal(normal.isError, false, normal.error?.message);
      assert.equal(normal.value.ok, true, normal.value.error);
      assert.equal(normal.value.report.dshVersion, hostVersion);
      assert(normal.value.report.plugins["dsh-plugin-compat-check"]);
      const invalid = await run("invalid", { profile: 123 });
      assert.equal(invalid.isError, false, invalid.error?.message);
      assert.equal(invalid.value.ok, false);
      assert.equal(invalid.value.exitCode, 3);
      assert.match(invalid.value.error, /profile/);
      rows[preset] = {
        via: preset === "ptc" ? "run_code" : name,
        version: normal.value.toolVersion,
        argumentsRejected: true,
        ...(preset === "ptc" ? { stateRetained: true } : {}),
      };
    } finally {
      await handle.dispose();
      assert.equal(ctx.agents.get(sessionId), undefined);
    }
  }
  return rows;
}
export const apply = runFixture(probe);
