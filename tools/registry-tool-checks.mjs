/** Exercises the actual private profile, its two scoped roots and the packaged skill. */
import assert from "node:assert/strict";
import path from "node:path";
import { invokeOwnedTool, registryHosts } from "./owned-tool-invocation.mjs";

const skill = "dsh-plugin-compat-check";
const name = "compat_check";
export function registryChecks(ctx, ToolStep, cwd, hostVersion) {
  assert(registryHosts.includes(hostVersion));
  const target = registryHosts.find((v) => v !== hostVersion);
  const sessionId = "owned-compat-ptc-" + path.basename(cwd);
  let sequence = 0;
  let ptc;
  ctx.effect(() => async () => {
    if (ptc) await (await ptc).dispose();
  });
  return async (mode, native) => {
    const removed = mode === "registry-disabled";
    const entries = (await ctx.skills.list()).filter((s) => s.name === skill);
    const definition = await ctx.skills.get(skill);
    assert.equal(entries.length, removed ? 0 : 1);
    if (removed) assert.equal(definition, undefined);
    else {
      assert.equal(definition.provider, skill);
      assert.match(definition.content, /compat_check/);
      assert.equal(definition.invocation.modelInvocable, true);
    }
    // Retain the same agent across unloading and hot reloading the plugin.
    ptc ??= ctx.agents.create({
      sessionId,
      meta: { cwd, agentPreset: "ptc" },
      async setup(agentCtx) {
        await ctx.agentPresets.mount(agentCtx, "ptc");
        agentCtx.tools.restrict({ allow: [name, "skill"] });
      },
    });
    const evidence = {};
    for (const [root, agent] of [
      ["native", native],
      ["ptc", (await ptc).agent],
    ]) {
      const call = (args, signal = AbortSignal.timeout(30000), tool = name) =>
        invokeOwnedTool({
          tools: ctx.tools,
          hostVersion,
          ToolStep,
          agent,
          name: tool,
          callId: "owned-" + root + "-" + ++sequence,
          arguments: args,
          signal,
          onDeclarations(names) {
            if (root === "native") assert.equal(names.includes(name), !removed);
            else assert.deepEqual(names, ["run_code"]);
          },
        });
      if (removed) {
        if (root === "native")
          await assert.rejects(call({}), /does not expose/);
        else {
          const missing = await call({});
          assert.equal(missing.isError, true);
          assert.match(
            missing.error.message,
            /compat_check|not a function|unknown tool/i,
          );
        }
        evidence[root] = { unloaded: true };
        continue;
      }
      const ordinary = await call({});
      assert.equal(ordinary.isError, false, ordinary.error?.message);
      assert.equal(ordinary.value.ok, true, ordinary.value.error);
      assert.equal(ordinary.value.report.dshVersion, hostVersion);
      assert.equal(ordinary.value.report.catalog.verified, true);
      const version = ordinary.value.toolVersion;
      if (mode === "registry-restored") {
        evidence[root] = { version, restored: true };
        continue;
      }
      const read = await call({ name: skill }, undefined, "skill");
      assert.equal(read.isError, false, read.error?.message);
      assert.match(read.value.content, /compat_check/);
      const preview = await call({ upgradeTo: target });
      assert.equal(preview.isError, false, preview.error?.message);
      assert.equal(preview.value.ok, true, preview.value.error);
      assert.equal(preview.value.report, null);
      assert.equal(preview.value.toolVersion, version);
      assert.equal(preview.value.upgradePreview.status, "compared");
      assert.equal(preview.value.upgradePreview.currentVersion, hostVersion);
      assert.equal(preview.value.upgradePreview.targetVersion, target);
      const invalid = await call({ profile: 123 });
      assert.equal(invalid.isError, false);
      assert.equal(invalid.value.ok, false);
      assert.equal(invalid.value.exitCode, 3);
      assert.equal(invalid.value.report.ok, false);
      assert.match(invalid.value.error, /profile/);
      const missing = await call({ profile: "absent-rc30-profile" });
      assert.equal(missing.isError, false);
      assert.equal(missing.value.ok, false);
      assert.equal(missing.value.exitCode, 3);
      assert.equal(missing.value.report.ok, false);
      assert.match(missing.value.error, /absent-rc30-profile/);
      const cancelled = await call({}, AbortSignal.abort());
      assert.equal(cancelled.isError, true);
      assert.equal(cancelled.error.info.code, "ABORTED_BEFORE_DISPATCH");
      evidence[root] = {
        version,
        ordinary: true,
        preview: true,
        target,
        skillRead: true,
        argumentsRejected: true,
        structuredError: true,
        cancelled: true,
      };
    }
    return { mode, hostVersion, skill: !removed, ...evidence };
  };
}
