import {
  REASONING_SLOT_NOTICE,
  SLOT_UNKNOWN_NOTICE,
  SLOT_UNREVIEWED_NOTICE,
} from "./finding-guidance.mjs";
import {
  captureInteractionArguments,
  captureInteractionSlot,
  checkInteraction,
} from "./interaction-semantics.mjs";
/** Small, version-bound semantic checks. No plugin execution or argument contents. */
// Source-reviewed semantics are independent of catalogue/runtime certification.
// This explicit allowlist must not grow from a target's claimed version.
const rc40Versions = ["0.4.0-rc.1", "0.4.0-rc.2"];
export const hasRc40Migrations = (version) => rc40Versions.includes(version);
export const SEMANTIC_VERSIONS = Object.freeze([
  "0.2.1-rc.2",
  "0.2.1-rc.3",
  "0.2.1-rc.5",
  "0.2.2-rc.1",
  "0.2.2-rc.2",
  "0.2.2-rc.3",
  "0.2.2-rc.5",
  "0.3.0-rc.2",
  "0.3.0-rc.3",
  "0.3.0-rc.4",
  "0.3.0-rc.5",
  ...rc40Versions,
]);
export const isSlotRegistration = (service, method) =>
  service === "slots" && method === "register";
const policyValues = new Set(["keep", "replace", "append"]);
const optionNames = [
  "prompt",
  "agentPreset",
  "clearPreviousDraft",
  "whenDraftExists",
];
export const semanticTarget = (service, method) =>
  (service === "uiWorkspace" && method === "startSession") ||
  (service === "timer" && ["setTimeout", "setInterval"].includes(method)) ||
  (service === "sessions" && method === "retain");
const migrationTargets = Object.freeze({
  host: {
    sessionProjections: [
      "register",
      "snapshot",
      "cachedSnapshot",
      "onChanged",
      "onEventChanged",
    ],
    agents: ["get", "create", "resume"],
    tools: ["resolve", "executable", "execute"],
    sessionController: [
      "events",
      "observeEvent",
      "follow",
      "state",
      "observeState",
      "wait",
      "control",
      "observeProjections",
      "projections",
    ],
  },
  client: {
    uiWorkspace: ["startSession"],
    sessions: ["retain", "using", "binding", "sessionOf", "scope"],
  },
});
const modernVersions = ["0.2.2-rc.2", "0.2.2-rc.3", "0.2.2-rc.5"];
const modernMigrationTargets = Object.freeze({
  host: {
    ...migrationTargets.host,
    agents: [
      ...migrationTargets.host.agents,
      "currentInitiator",
      "requireInitiator",
      "withInitiator",
      "withoutInitiator",
      "register",
      "setFactory",
    ],
    tools: [...migrationTargets.host.tools, "selectExecutor", "setExecutor"],
    sessions: ["get", "create", "prepare", "fork", "flush"],
    sessionPersistence: ["create", "open"],
    subagents: [
      "startActivation",
      "resolveName",
      "namesOf",
      "listDescendants",
      "sendMessage",
      "interrupt",
    ],
    agentTeams: [
      "createTask",
      "getTask",
      "listTasks",
      "updateTask",
      "setEnabled",
    ],
    pluginManager: ["listBundles", "updateBundle", "installBundle"],
    mcpManager: [
      "list",
      "register",
      "watch",
      "restart",
      "probe",
      "probeFromClient",
    ],
  },
  client: migrationTargets.client,
});
const rc5MigrationTargets = Object.freeze({
  host: {
    ...modernMigrationTargets.host,
    llm: ["stream"],
    web: ["search", "searchReady", "fetch"],
  },
  client: modernMigrationTargets.client,
});

const registryVersion = "0.3.0-rc.2";
const interactionVersions = [
  "0.3.0-rc.3",
  "0.3.0-rc.4",
  "0.3.0-rc.5",
  ...rc40Versions,
];
const registryVersions = [registryVersion, ...interactionVersions];
const registryTargets = Object.freeze({
  host: {
    agentLoop: ["createAgent", "createFromData", "resume"],
    agents: ["create", "createFromData", "get", "resume"],
    connection: ["requestRejection"],
    deepseekAccount: ["rejectToken", "resolveToken"],
    deepseekAuth: ["authorize"],
    sessionProjectionCache: [
      "cachedPredecessorTitle",
      "cachedSnapshot",
      "coldSnapshot",
      "hydratePrepared",
    ],
    sessionProjections: [
      "cachedSnapshot",
      "checkpoint",
      "hydrate",
      "register",
      "restore",
      "restoreFloor",
      "snapshot",
      "snapshotData",
      "viewCheckpoint",
    ],
    sessions: ["create", "fork", "prepare"],
    tools: [
      "definitions",
      "executable",
      "execute",
      "register",
      "resolve",
      "schemas",
      "selectExecutor",
      "setExecutor",
    ],
  },
  client: {
    sessions: ["retain"],
    slots: ["register"],
    uiWorkspace: ["startSession"],
  },
});

const interactionTargets = {
  host: {
    ...registryTargets.host,
    userQuestions: [
      "ask",
      "askTimed",
      "attachWait",
      "holdTimeout",
      "watchTimeout",
    ],
    appCastOverlays: ["register"],
  },
  client: registryTargets.client,
};

// Older reviewed versions keep their existing guidance. Unknown versions
// can identify the entry and report an unreviewed semantic boundary.
function migrationTargetsFor(version) {
  if (interactionVersions.includes(version)) return interactionTargets;
  if (version === registryVersion) return registryTargets;
  if (version === "0.2.2-rc.5" || !SEMANTIC_VERSIONS.includes(version))
    return rc5MigrationTargets;
  return modernVersions.includes(version)
    ? modernMigrationTargets
    : migrationTargets;
}
function migrationTarget(side, service, method, version) {
  const matches = (targets) => {
    const services = targets[side];
    return (
      services != null &&
      Object.hasOwn(services, service) &&
      services[service].includes(method)
    );
  };
  return (
    matches(migrationTargetsFor(version)) ||
    (!SEMANTIC_VERSIONS.includes(version) && matches(interactionTargets))
  );
}
const hasReasoningContract = (version) =>
  ["0.2.1-rc.5", "0.2.2-rc.1", ...modernVersions, ...registryVersions].includes(
    version,
  );
const hasMigrationContract = (version) =>
  ["0.2.2-rc.1", ...modernVersions, ...registryVersions].includes(version);
const unknown = () => ({ kind: "unknown" });
function scalar(value, name, generation) {
  if (value?.kind !== "constant" || value.semanticGeneration !== generation)
    return unknown();
  const kind = typeof value.value;
  if (!["string", "number", "boolean"].includes(kind)) return unknown();
  return {
    kind,
    ...(name === "whenDraftExists" && kind === "string"
      ? { policy: policyValues.has(value.value) ? value.value : "invalid" }
      : name === "clearPreviousDraft" && kind === "boolean"
        ? { enabled: value.value }
        : name === "agentPreset" && value.value === "chat"
          ? { chat: true }
          : {}),
  };
}
/** Called after all argument expressions; copies facts, never mutable references. */
export function captureSemanticArguments(
  service,
  method,
  values,
  nodes,
  unboundUndefined,
  generation,
) {
  if (service === "slots" && ["register", "registerFactory"].includes(method)) {
    const options = values[0];
    const name =
      options?.kind === "object" &&
      !options.opaque &&
      options.semanticGeneration === generation
        ? options.fields.get("name")
        : null;
    if (
      nodes.some((n) => n.type === "SpreadElement") ||
      name?.kind !== "constant" ||
      name.semanticGeneration !== generation ||
      typeof name.value !== "string"
    )
      return unknown();
    // Persist only bounded facts, never a user-selected name or callback body.
    const interaction = captureInteractionSlot(
      name.value,
      method,
      values,
      generation,
    );
    if (interaction) return interaction;
    return {
      kind:
        name.value === "conversation.chat.reasoning.body"
          ? "reasoning-body"
          : name.value === "settings.plugins.tab"
            ? "legacy-plugin-tab"
            : "other-slot",
    };
  }
  if (service === "tools" && method === "register") {
    const options = values[1];
    if (nodes.some((n) => n.type === "SpreadElement")) return unknown();
    if (!nodes[1] || unboundUndefined(nodes[1])) return { kind: "plain-tool" };
    if (
      options?.kind !== "object" ||
      options.opaque ||
      options.semanticGeneration !== generation
    )
      return unknown();
    return { kind: options.fields.has("when") ? "tool-when" : "plain-tool" };
  }
  if (service === "sessionProjections" && method === "register") {
    const definition = values[0];
    if (
      nodes.some((n) => n.type === "SpreadElement") ||
      definition?.kind !== "object" ||
      definition.opaque ||
      definition.semanticGeneration !== generation
    )
      return unknown();
    const value = definition.fields.get("stateVersion");
    if (value?.kind !== "constant" || value.semanticGeneration !== generation)
      return unknown();
    return {
      kind: "projection-definition",
      validStateVersion: Number.isSafeInteger(value.value) && value.value >= 0,
    };
  }
  if (service !== "uiWorkspace" || method !== "startSession")
    return captureInteractionArguments(
      service,
      method,
      values,
      nodes,
      unboundUndefined,
      generation,
    );
  if (nodes.some((node) => node.type === "SpreadElement")) return unknown();
  const value = values[1],
    node = nodes[1];
  if (!node || unboundUndefined(node)) return { kind: "omitted" };
  if (
    value?.kind !== "object" ||
    value.opaque ||
    value.semanticGeneration !== generation
  )
    return unknown();
  const fields = Object.create(null);
  for (const name of optionNames)
    if (value.fields.has(name))
      fields[name] = scalar(value.fields.get(name), name, generation);
  return { kind: "options", fields };
}
export function mergeSemanticArguments(a, b) {
  return JSON.stringify(a) === JSON.stringify(b) ? a : unknown();
}

const record = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const legacySource =
  /^(?:packages\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.ts|vendor\/timer\/src\/index\.ts)$/;
const additionalSources = [
  "packages/bundle/web-app/presets/chat.patch.yml",
  "packages/bundle/sdk-preset/presets/chat.patch.yml",
  "packages/client/ui-approval/src/client/ApprovalCard.tsx",
  "packages/computer-use/cua/src/client/ApplicationApproval.tsx",
];
function validNotice(b, notice) {
  return (
    record(notice) &&
    typeof notice.message === "string" &&
    notice.message.length > 0 &&
    notice.message.length <= 2048 &&
    typeof notice.source === "string" &&
    Object.hasOwn(b.sources, notice.source)
  );
}
/** Metadata governance, not a substitute for source review or runtime acceptance. */
export function validateSemanticBaselines(rules) {
  const group = rules.apiSemantics;
  if (!record(group) || group.schemaVersion !== 1 || !record(group.baselines))
    return ["Invalid semantic baseline schema"];
  const errors = [],
    versions = SEMANTIC_VERSIONS;
  const entries = Object.entries(group.baselines);
  if (!entries.length || entries.length > versions.length)
    return ["Invalid semantic version count"];
  for (const [version, b] of entries) {
    if (
      !versions.includes(version) ||
      !record(b) ||
      b.sourceTag !== "dsh-v" + version ||
      !digest(b.sourceArchiveSha256) ||
      !record(b.sources) ||
      Object.keys(b.sources).length >
        (interactionVersions.includes(version) ? 48 : 24) ||
      !Object.keys(b.sources).length ||
      Object.entries(b.sources).some(
        ([p, h]) =>
          !(
            legacySource.test(p) ||
            (interactionVersions.includes(version) &&
              additionalSources.includes(p))
          ) || !digest(h),
      ) ||
      (version === registryVersion &&
        (b.questionRequest?.source !==
          "packages/interaction/user-questions/src/index.ts" ||
          !digest(b.questionRequest.sha256))) ||
      (interactionVersions.includes(version) &&
        (!record(b.interactionNotices) ||
          additionalSources.some((file) => !Object.hasOwn(b.sources, file)) ||
          [
            "chat",
            "questionEvent",
            "questionCard",
            "approvalCard",
            "overlay",
          ].some((key) => !validNotice(b, b.interactionNotices[key])))) ||
      !record(b.startSession) ||
      !Object.hasOwn(b.sources, b.startSession.source) ||
      !record(b.startSession.options) ||
      !Object.keys(b.startSession.options).length ||
      Object.entries(b.startSession.options).some(
        ([k, v]) =>
          !optionNames.includes(k) ||
          v !== (k === "clearPreviousDraft" ? "boolean" : "string"),
      ) ||
      (hasReasoningContract(version) &&
        (!record(b.reasoningBody) ||
          b.reasoningBody.slot !== "conversation.chat.reasoning.body" ||
          b.reasoningBody.rawField !== "rawText" ||
          b.reasoningBody.displayField !== "text" ||
          !Object.hasOwn(b.sources, b.reasoningBody.source) ||
          !Object.hasOwn(b.sources, b.reasoningBody.displaySource))) ||
      (!hasReasoningContract(version) && b.reasoningBody !== undefined) ||
      (hasMigrationContract(version) &&
        (!record(b.migrationNotices) ||
          Object.entries(migrationTargetsFor(version)).some(
            ([side, services]) =>
              Object.entries(services).some(([service, methods]) =>
                methods.some((method) => {
                  const n = b.migrationNotices[`${side}:${service}.${method}`];
                  return !validNotice(b, n);
                }),
              ),
          ))) ||
      !record(b.notices) ||
      Object.keys(b.notices).length > 3 ||
      Object.entries(b.notices).some(
        ([api, n]) =>
          ![
            "timer.setTimeout",
            "timer.setInterval",
            "sessions.retain",
          ].includes(api) ||
          !record(n) ||
          !["弃用", "生命周期"].includes(n.kind) ||
          typeof n.message !== "string" ||
          !n.message ||
          n.message.length > 1024 ||
          !Object.hasOwn(b.sources, n.source),
      )
    )
      errors.push("Invalid semantic baseline: " + version);
  }
  return errors;
}

/** Findings are nonfatal contract risks; maintenance/lifetime notices stay limitations. */
export function checkApiSemantics(plugin, rules, version) {
  const findings = [],
    limitations = [];
  const baseline =
    validateSemanticBaselines(rules).length === 0 &&
    Object.hasOwn(rules.apiSemantics.baselines, version)
      ? rules.apiSemantics.baselines[version]
      : null;
  for (const site of plugin.semanticSites || []) {
    if (site.rc401) {
      if (!hasRc40Migrations(version)) continue;
      const { service, method, message, severity } = site.rc401;
      if (site.uncertain) {
        limitations.push(`无法确认迁移项是否启用：${site.file}:${site.line}`);
        continue;
      }
      if (severity === "info") {
        limitations.push(`迁移提示：${site.file}:${site.line}；${message}`);
        continue;
      }
      const { file, line, column, start, end } = site;
      findings.push({
        category: "api-migration",
        service,
        method,
        severity: "degraded",
        certainty: "suspected",
        impactBasis: "inferred",
        location: { file, line, column, start, end },
        impact: message,
        basis: `DSH ${version} 升级指南及接口声明，静态迁移风险，未实测业务影响`,
        ruleSource: "rule",
        ruleRef: `rc401.${service}.${method}`,
        evidence: {
          dshVersion: version,
          side: site.sides.includes("host") ? "host" : "client",
        },
      });
      continue;
    }
    if (site.event === "user-questions/request" || site.remote) {
      if (!interactionVersions.includes(version) || !baseline) continue;
      const remote = site.remote;
      const notice =
        remote && site.sides?.includes("client")
          ? baseline.migrationNotices["host:userQuestions." + remote]
          : site.event === "user-questions/request" &&
              site.sides?.includes("host")
            ? baseline.interactionNotices.questionEvent
            : null;
      if (notice) {
        const name = remote ? "remote.userQuestions." + remote : site.event;
        limitations.push(
          `迁移提示：${name} @ ${site.file}:${site.line} [DSH ${version}]；${notice.message}`,
        );
      }
      continue;
    }
    if (site.config === "agent-loop.agents") {
      const where = `agent-loop.agents @ ${site.file}:${site.line} [DSH ${version ?? "未知"}]`;
      if (site.uncertain)
        limitations.push(`配置覆盖限制：${where}，无法确认最终生效的插件行`);
      else if (version === "0.3.0-rc.1")
        limitations.push(
          `配置拒绝：${where}，请移除 agents 并通过 ctx.agents.create 或 resume 管理 Agent`,
        );
      else if (registryVersions.includes(version) && baseline)
        limitations.push(
          `配置已弃用：${where}，宿主忽略该项，不再据此创建或恢复 Agent。请使用 ctx.agents.create 或 resume`,
        );
      else if (!baseline)
        limitations.push(`配置语义未审查：${where}，无法确定是否创建 Agent`);
      continue;
    }
    if (site.event !== "agent/request" || !site.sides?.includes("host"))
      continue;
    const context = `agent/request @ ${site.file}:${site.line} [DSH ${version ?? "未知"}]`;
    const notice = baseline?.migrationNotices?.["host:agents.get"];
    limitations.push(
      notice
        ? `迁移提示：${context}；${notice.message}`
        : `语义未审查（事件契约）：${context}；不借用邻近版本的回调契约`,
    );
  }
  for (const site of plugin.callSites || []) {
    const api = `${site.service}.${site.method}`;
    const at = `${site.file}:${site.line}`;
    const context = `${api} @ ${at} [DSH ${version ?? "未知"}]`;
    if (baseline && registryVersions.includes(version)) {
      checkInteraction({
        site,
        api,
        context,
        baseline,
        version,
        findings,
        limitations,
      });
    }
    if (
      !(
        (site.sides?.includes("client") &&
          (semanticTarget(site.service, site.method) ||
            isSlotRegistration(site.service, site.method))) ||
        site.sides?.some((side) =>
          migrationTarget(side, site.service, site.method, version),
        )
      )
    )
      continue;
    for (const side of site.sides || []) {
      if (!migrationTarget(side, site.service, site.method, version)) continue;
      if (isSlotRegistration(site.service, site.method)) continue;
      if (
        api === "tools.register" &&
        site.semanticArguments?.kind !== "tool-when"
      ) {
        if (site.semanticArguments?.kind !== "plain-tool")
          limitations.push(`参数未能静态确定：${context} 的注册条件未知`);
        continue;
      }
      const notice = baseline?.migrationNotices?.[`${side}:${api}`];
      if (notice) limitations.push(`迁移提示：${context}；${notice.message}`);
      else if (side !== "client" || !semanticTarget(site.service, site.method))
        limitations.push(
          `语义未审查（迁移/生命周期）：${context}；不借用邻近版本的运行行为`,
        );
    }
    if (
      api === "sessionProjections.register" &&
      site.sides?.includes("host") &&
      baseline?.migrationNotices
    ) {
      if (
        site.semanticArguments?.kind === "projection-definition" &&
        !site.semanticArguments.validStateVersion
      ) {
        findings.push({
          category: "api-argument-invalid",
          service: site.service,
          method: site.method,
          severity: "degraded",
          certainty: site.inferredReceiver ? "suspected" : "certain",
          impactBasis: "inferred",
          location: {
            file: site.file,
            line: site.line,
            column: site.column,
            start: site.start,
            end: site.end,
          },
          impact: "stateVersion 参数不符：必须为非负安全整数；未实测业务失败",
          basis: `固定官方源码的投影注册契约，精确版本 ${version}；不验证回调或注册完成顺序`,
          ruleSource: "rule",
          ruleRef: `apiSemantics.baselines.${version}.migrationNotices.host:sessionProjections.register`,
          evidence: {
            dshVersion: version,
            side: "host",
            option: "stateVersion",
            sourceArchiveSha256: baseline.sourceArchiveSha256,
            source:
              baseline.migrationNotices["host:sessionProjections.register"]
                .source,
          },
        });
      } else if (site.semanticArguments?.kind !== "projection-definition")
        limitations.push(
          `参数未能静态确定：${context} 的 stateVersion；动态、展开、访问器或逃逸值不证明参数正确`,
        );
    }
    if (
      !site.sides?.includes("client") ||
      (!semanticTarget(site.service, site.method) &&
        !isSlotRegistration(site.service, site.method))
    )
      continue;
    if (isSlotRegistration(site.service, site.method)) {
      const args = site.semanticArguments;
      if (
        [
          "other-slot",
          "overlay-entry",
          "approval-card",
          "question-card",
        ].includes(args?.kind)
      )
        continue;
      if (args?.kind === "legacy-plugin-tab") {
        const entry = baseline?.migrationNotices?.["client:slots.register"];
        if (entry)
          limitations.push(
            `迁移提示：${context} settings.plugins.tab；${entry.message}`,
          );
        else if (!baseline)
          limitations.push(
            `槽位覆盖限制：${context}；${SLOT_UNREVIEWED_NOTICE}`,
          );
        continue;
      }
      const notice = !baseline?.reasoningBody
        ? SLOT_UNREVIEWED_NOTICE
        : args?.kind !== "reasoning-body"
          ? SLOT_UNKNOWN_NOTICE
          : REASONING_SLOT_NOTICE;
      limitations.push(
        `${notice === REASONING_SLOT_NOTICE ? "槽位语义提示" : "槽位覆盖限制"}：${context}；${notice}`,
      );
      continue;
    }
    if (!baseline) {
      limitations.push(
        `语义未审查（参数/弃用/生命周期）：${context}；不借用邻近版本或回退目录认证`,
      );
      continue;
    }
    const notice = baseline.notices[api];
    if (notice)
      limitations.push(
        `语义提示·${notice.kind}：${context}；${notice.message}`,
      );
    if (api !== "uiWorkspace.startSession") continue;
    const args = site.semanticArguments;
    if (!args || args.kind === "unknown") {
      limitations.push(
        `参数未能静态确定：${context}；动态、展开、访问器或合并值不证明参数正确`,
      );
      continue;
    }
    const add = (option, category, message) =>
      findings.push({
        category,
        service: site.service,
        method: site.method,
        severity: "degraded",
        certainty: site.inferredReceiver ? "suspected" : "certain",
        impactBasis: "inferred",
        location: {
          file: site.file,
          line: site.line,
          column: site.column,
          start: site.start,
          end: site.end,
        },
        impact: `${option} ${message}；可能改变或忽略草稿处理，未实测业务失败`,
        basis: `固定官方源码的客户端参数契约，精确版本 ${version}；方法存在或能力守卫不验证参数`,
        ruleSource: "rule",
        ruleRef: `apiSemantics.baselines.${version}.startSession.${option}`,
        evidence: {
          dshVersion: version,
          side: "client",
          option,
          sourceArchiveSha256: baseline.sourceArchiveSha256,
          source: baseline.startSession.source,
        },
      });
    if (args.kind === "options") {
      for (const [name, value] of Object.entries(args.fields)) {
        if (value.kind === "unknown") {
          limitations.push(
            `参数未能静态确定：${context} 的 ${name}；不猜测运行时值`,
          );
          continue;
        }
        const expected = baseline.startSession.options[name];
        if (!expected) {
          add(
            name,
            "api-option-unsupported",
            "不在此版本已审查的选项中，官方实现未使用该字段",
          );
        } else if (
          value.kind !== expected ||
          (name === "whenDraftExists" && value.policy === "invalid")
        ) {
          add(
            name,
            "api-argument-invalid",
            "参数不符：类型或枚举值不符合公开契约",
          );
        }
      }
      if (baseline.startSession.options.whenDraftExists) {
        const explicit = args.fields.whenDraftExists;
        if (
          explicit?.kind === "string" &&
          explicit.policy !== "invalid" &&
          args.fields.clearPreviousDraft
        )
          limitations.push(
            `语义提示·选项：${context}；whenDraftExists 优先于兼容选项 clearPreviousDraft，后者仍受支持`,
          );
        else if (!explicit && args.fields.prompt?.kind === "string")
          limitations.push(
            `语义提示·选项：${context}；未显式提供 whenDraftExists 时默认保留已有草稿，clearPreviousDraft 为 true 才采用 replace；不证明已提交或创建了新会话`,
          );
      }
    }
  }
  return { findings, limitations };
}
