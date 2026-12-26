/** Runs only inside a disposable host. No model, account or computer action. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sampleServices } from "../lib/observation.mjs";
import { snapshotForBaseline } from "../lib/baseline.mjs";
import { registryChecks } from "./registry-tool-checks.mjs";

const tool = "compat_check";
const marker = "owned prior chat message";
const services = [
  "computerUse",
  "appCastOverlays",
  "cuaEnabled",
  "tools",
  "skills",
];
export const inject = [
  "loader",
  "tools",
  "agentPresets",
  "agents",
  "skills",
  "systemPrompt",
];

async function check(ctx, { hostModule, hostVersion, cwd, mode }) {
  const scope = path.basename(cwd);
  const history = "owned-preset-history-" + scope;
  const resolve = (id) =>
    import(
      pathToFileURL(createRequire(hostModule).resolve("@deepseek-ai/dsh-" + id))
        .href
    );
  const { ToolStep } = await resolve("tools/pipeline");
  const { createUserMessage } = await resolve("llm");
  const custom = mode === "custom";
  const restored = mode === "resumed";
  const seed = mode === "seed" || custom;
  const limited =
    ["0.3.0-rc.3", "0.3.0-rc.4", "0.3.0-rc.5"].includes(hostVersion) && !custom;
  const receipt = { hostVersion, mode };
  const sample = sampleServices(ctx, services, { dshVersion: hostVersion });
  assert.equal(sample.sampling.truncated, false);
  receipt.services = Object.fromEntries(
    services.map((key) => [key, sample.root[key].status]),
  );
  receipt.cuaEnabled = ctx.get("cuaEnabled", false) ?? null;
  receipt.builtins = [...ctx.loader.entries()]
    .map((e) => e.options.name)
    .filter((name) =>
      /^@deepseek-ai\/dsh-(cua($|-|\/)|computer-use$|app-cast$)/.test(name),
    )
    .sort();

  async function open(preset) {
    const setup = async (agentCtx, agent) => {
      const id =
        restored && preset === "chat"
          ? ctx.agentPresets.presetForSession(agent.session)
          : preset;
      assert.equal(id, preset);
      const mounted = await ctx.agentPresets.mount(agentCtx, id);
      assert.equal(mounted.id, id);
    };
    if (restored && preset === "chat")
      return ctx.agents.resume({ resumeSessionId: history, setup });
    return ctx.agents.create({
      sessionId:
        seed && preset === "chat"
          ? history
          : "owned-" + scope + "-" + mode + "-" + preset,
      meta: { cwd, agentPreset: preset },
      setup,
    });
  }

  const chat = await open("chat");
  try {
    const { agent } = chat;
    const toolStep = ToolStep.capture(ctx.tools, agent);
    const names = toolStep.declarations.map((t) => t.name).sort();
    receipt.chatTools = names;
    if (limited) {
      assert(
        names.every((name) => ["web_search", "web_fetch"].includes(name)),
        JSON.stringify(names),
      );
      assert(names.includes("web_fetch"), JSON.stringify(names));
    } else assert(names.includes(tool), JSON.stringify(names));
    if (custom) assert.deepEqual(names, [tool]);
    const prompt = await ctx.systemPrompt.assemble({
      scope: agent,
      agent,
      toolStep,
    });
    assert.deepEqual(prompt.tools.map((row) => row.name).sort(), names);
    receipt.cwdHint = prompt.sections.some((row) =>
      row.text.includes("Current working directory:"),
    );
    if (limited) assert.equal(receipt.cwdHint, false);
    if (seed) {
      agent.session.append("agent-preset/selected", { agentPreset: "chat" });
      agent.session.append("turn/start", { turn: 1 });
      agent.session.append(
        "user/message",
        createUserMessage({
          content: [{ type: "text", text: marker }],
          source: { kind: "user" },
        }),
        { surfaceOp: "append" },
      );
      agent.session.append("turn/end", {
        turn: 1,
        reason: { kind: "completed" },
      });
    }
    if (restored || seed) {
      assert.equal(ctx.agentPresets.presetForSession(agent.session), "chat");
      assert(
        agent.session
          .snapshotEvents()
          .some(
            (e) =>
              e.type === "user/message" &&
              e.data.content.some((c) => c.text === marker),
          ),
      );
      receipt.historyPreserved = true;
    }
    // Deliberately enter the actual pipeline even when no such tool was
    // declared. A helper's local "not exposed" error cannot verify host policy.
    const callId = "owned-chat-" + mode;
    const { results } = await ctx.tools.execute({
      agent,
      toolStep,
      signal: AbortSignal.timeout(45000),
      calls: [{ id: callId, name: tool, arguments: "{}" }],
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].callId, callId);
    const { result } = results[0];
    assert.equal(result.isError, limited, result.error?.message);
    if (limited) {
      assert.equal(result.error.info.code, "UNKNOWN_TOOL");
      receipt.chatResult = result.error.info.code;
    } else {
      assert.equal(result.value.ok, true, result.value.error);
      receipt.chatResult = "ok";
    }
  } finally {
    await chat.dispose();
  }
  if (seed) return receipt;

  const standard = await open("standard");
  try {
    const agent = standard.agent;
    const step = ToolStep.capture(ctx.tools, agent);
    const names = step.declarations.map((t) => t.name);
    assert(names.includes(tool) && names.includes("skill"));
    receipt.standardTools = names
      .filter((name) => /computer|cua|compat_check|^skill$/.test(name))
      .sort();
    const { results } = await ctx.tools.execute({
      agent,
      toolStep: step,
      signal: AbortSignal.timeout(45000),
      calls: [{ id: "owned-baseline", name: tool, arguments: "{}" }],
    });
    const { result } = results[0];
    assert.equal(result.isError, false, result.error?.message);
    assert.equal(result.value.ok, true, result.value.error);
    const { report } = result.value;
    assert.equal(report.dshVersion, hostVersion);
    assert.equal(report.catalog.verified, true);
    assert(report.plugins["dsh-plugin-compat-check"]);
    receipt.baseline = snapshotForBaseline(report, hostVersion);
    if (mode === "default") {
      receipt.registry = await registryChecks(
        ctx,
        ToolStep,
        cwd,
        hostVersion,
      )("registry", agent);
    }
  } finally {
    await standard.dispose();
  }
  return receipt;
}

export function apply(ctx, options) {
  const finish = (result) => {
    fs.writeFileSync(options.output + ".tmp", JSON.stringify(result), {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(options.output + ".tmp", options.output);
  };
  const timer = setImmediate(async () => {
    try {
      await ctx.loader.await();
      finish(await check(ctx, options));
    } catch (e) {
      finish({ error: String(e.stack || e).slice(0, 1800) });
    }
  });
  ctx.effect(() => () => clearImmediate(timer));
}
