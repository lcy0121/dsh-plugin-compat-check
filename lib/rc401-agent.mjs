/** Source-bound 0.4.0-rc.1 migrations. Never include plugin argument values. */
const notice = (service, method, message) => ({ service, method, message });
const retiredPackages = new Set([
  "workflow",
  "workflow-ptc",
  "tool-workflow",
  "client-ui-workflow-run",
  "tool-ralph",
  "experimental-ralph-bundle",
]);
const replacements = new Map([
  [
    "agent",
    new Map([
      [
        "agentCarrier",
        "改用 agentEvents(ctx, agent) 或 scopeTarget(agent, agent)",
      ],
      ["RequestErrorAction", "改用 RequestFinishAction"],
      ["CreateAgentFromDataOptions", "改用 AgentStartOptions"],
    ]),
  ],
  [
    "subagent",
    new Map([
      [
        "parentAgentOptionsForDelegation",
        "改用 resolveChildAgentOptions 和 resolveChildDepth",
      ],
      [
        "STRUCTURED_OUTPUT_TOOL",
        "删除结构化输出协议，读取最终回复或核验任务产物",
      ],
    ]),
  ],
]);
const prefix = "@deepseek-ai/dsh-";
export function retiredAgentPackage(name) {
  if (typeof name !== "string" || !name.startsWith(prefix)) return null;
  const short = name.slice(prefix.length);
  if (retiredPackages.has(short))
    return notice(
      "workflowEngine",
      short,
      "已移除 workflow 和 Ralph，移除旧依赖，按需改用子代理",
    );
  if (short === "agent-tool-presentation")
    return notice(
      "tools",
      short,
      "旧选择器已移除，预设需直接声明 tool-registry-native 或 tool-registry-ptc",
    );
  if (short === "ptc-runtime-node/configuration")
    return notice(
      "ptcRuntime",
      "configuration",
      "配置子路径已移除，检查 runtime.retainsState 和 stateOwner",
    );
  return null;
}
// Match the merged active row. The host tolerates legacy defaults.
export function agentConfigMigration(name, config) {
  if (!(config instanceof Map)) return null;
  if (
    name === prefix + "system-prompt" &&
    Array.isArray(config.get("toolOrder")) &&
    config.get("toolOrder").some((id) => id === "workflow" || id === "ralph")
  )
    return notice(
      "systemPrompt",
      "toolOrder",
      "从 toolOrder 移除已退役的 workflow 和 ralph",
    );
  if (name === prefix + "tools" && config.has("mode"))
    return notice("tools", "mode", "删除 mode，在预设中直接选择工具注册表");
  if (name === prefix + "cua") {
    const standalone = config.get("standaloneRunCode");
    if (!(standalone instanceof Map)) return null;
    config = standalone.get("runtime");
  } else if (name !== prefix + "ptc-runtime-node") return null;
  if (!(config instanceof Map)) return null;
  for (const [key, fallback] of [
    ["executionMode", "persistent-in-memory"],
    ["scriptPersistence", false],
    ["replScoped", true],
  ])
    if (config.has(key) && config.get(key) !== fallback)
      return notice(
        "ptcRuntime",
        key,
        "PTC 已统一使用 scoped-repl，请移除旧版非默认配置 " + key,
      );
  return null;
}
const member = (n) =>
  n?.type === "MemberExpression" || n?.type === "OptionalMemberExpression";
const key = (n) =>
  n?.computed
    ? n.property.type === "StringLiteral"
      ? n.property.value
      : null
    : n?.property?.name;
function props(node) {
  if (node?.type !== "ObjectExpression") return new Map();
  const result = new Map();
  for (const p of node.properties) {
    if (p.type === "SpreadElement" || p.computed) return new Map();
    result.set(p.key.name ?? p.key.value, p.value ?? p);
  }
  return result;
}
export function inspectAgent(node, isContext) {
  if (
    [
      "ImportDeclaration",
      "ExportNamedDeclaration",
      "ExportAllDeclaration",
      "ImportExpression",
    ].includes(node.type)
  ) {
    const name = node.source?.value;
    const removed = retiredAgentPackage(name);
    if (removed) return removed;
    if (typeof name !== "string" || !name.startsWith(prefix)) return null;
    const service = name.slice(prefix.length);
    const table = replacements.get(service);
    if (table)
      for (const spec of node.specifiers ?? []) {
        const id = spec.imported ?? spec.local;
        if (!["ImportSpecifier", "ExportSpecifier"].includes(spec.type))
          continue;
        const method = id?.name ?? id?.value;
        if (table.has(method))
          return notice(
            service,
            method,
            method + " 已移除，" + table.get(method),
          );
      }
    return null;
  }
  if (
    !["CallExpression", "OptionalCallExpression"].includes(node.type) ||
    !member(node.callee)
  )
    return null;
  const receiver = node.callee.object,
    method = key(node.callee);
  const [first, second] = node.arguments;
  if (
    ["on", "once"].includes(method) &&
    first?.type === "StringLiteral" &&
    first.value === "agent/request-error" &&
    isContext(receiver)
  )
    return notice(
      "agent",
      "agent/request-error",
      "改监听 agent/request-finish，按 reason.kind 区分 error、aborted 和正常结束",
    );
  if (!member(receiver) || !isContext(receiver.object)) return null;
  const service = key(receiver);
  if (service === "agentLoop" && method === "create")
    return notice(
      service,
      method,
      "改用 ctx.agents.create，读取 handle.agent，使用后释放句柄",
    );
  if (service === "workflowEngine" && method === "start")
    return notice(
      service,
      method,
      "工作流引擎已移除，按需改用 ctx.subagents.startActivation",
    );
  if (
    service === "subagents" &&
    method === "startActivation" &&
    props(first).has("outputSchema")
  )
    return notice(
      service,
      method,
      "移除 outputSchema，读取子代理最终回复或核验任务产物",
    );
  if (service !== "agents") return null;
  const opts = props(first);
  if (
    method === "setFactory" &&
    !opts.has("start") &&
    ["createAgent", "createFromData", "resume"].some((k) => opts.has(k))
  )
    return notice(
      service,
      method,
      "工厂改用 AgentFactory.start(ownerCtx, request)，区分 create、data 和 resume",
    );
  if (
    method === "createFromData" &&
    props(second).get("mode")?.value === "restore"
  )
    return notice(
      service,
      method,
      "恢复已存会话改用 ctx.agents.resume({ resumeSessionId })",
    );
  if (method === "create") {
    const seed = opts.get("seed");
    if (
      (seed?.type === "ArrayExpression" &&
        seed.elements.some((el) => el && el.type !== "SpreadElement")) ||
      (opts.get("inheritedEventCount")?.type === "NumericLiteral" &&
        opts.get("inheritedEventCount").value > 0) ||
      opts.get("parentSource")?.type === "ObjectExpression" ||
      props(opts.get("meta")).get("isSeeded")?.value === true
    )
      return notice(
        service,
        method,
        "导入或分支会话应把可写会话数据交给 ctx.agents.createFromData",
      );
  }
  return null;
}
