// Cordis P19 maps service keys, never property paths or event names.
export const normalizeCordisKey = (key) => key.replaceAll(".", ":");

function unwrap(node) {
  while (
    [
      "TSAsExpression",
      "TSTypeAssertion",
      "TSNonNullExpression",
      "TSSatisfiesExpression",
      "ParenthesizedExpression",
    ].includes(node?.type)
  )
    node = node.expression;
  return node;
}

const isMember = (n) =>
  n?.type === "MemberExpression" || n?.type === "OptionalMemberExpression";
const literal = (n) => {
  n = unwrap(n);
  return n?.type === "StringLiteral" ? n.value : undefined;
};
const name = (n) => (n.computed ? literal(n.property) : n.property.name);
const legacy = (key) => key?.includes(".");
function oldKey(input, declaration, matches = legacy) {
  const n = unwrap(input);
  if (!declaration) return matches(literal(n));
  if (n?.type === "ArrayExpression")
    return n.elements.some((item) => matches(literal(item)));
  if (n?.type === "ObjectExpression")
    return n.properties.some(
      (p) =>
        p.type === "ObjectProperty" &&
        matches(literal(p.key) ?? (!p.computed ? p.key.name : undefined)),
    );
  return false;
}

function migration(method) {
  return {
    service: "context",
    method,
    severity: "info",
    message:
      "Cordis 仍兼容点号关联服务键。建议将服务键中的点号改为冒号（如 remote:goals），保留 ctx.remote.goals 属性访问。",
  };
}

const timer = (method) => ({
  service: "timer",
  method,
  message:
    "旧 timer 服务已改为 std:timer。注入 std:timer 后访问 ctx.std.timer，或使用 ctx.timeout、ctx.interval 等原有辅助方法。",
});
const timerKey = (n, declaration) =>
  oldKey(n, declaration, (key) => key === "timer");

/** Only inspect literal service keys and options on proven context receivers. */
export function inspectCordis(node, isContext) {
  if (
    isMember(node) &&
    name(node) === "timer" &&
    isContext(unwrap(node.object))
  )
    return timer("timer");
  if (
    node.type === "ExportNamedDeclaration" &&
    node.declaration?.type === "VariableDeclaration"
  ) {
    if (
      node.declaration.declarations.some(
        (d) => d.id.name === "inject" && timerKey(d.init, true),
      )
    )
      return timer("inject");
    return node.declaration.declarations.some(
      (d) => d.id.name === "inject" && oldKey(d.init, true),
    )
      ? migration("inject")
      : null;
  }
  if (
    node.type === "AssignmentExpression" &&
    node.operator === "=" &&
    isMember(node.left) &&
    name(node.left) === "inject"
  ) {
    const owner = node.left.object;
    if (
      (owner.name === "exports" ||
        (isMember(owner) &&
          owner.object.name === "module" &&
          name(owner) === "exports")) &&
      (oldKey(node.right, true) || timerKey(node.right, true))
    )
      return timerKey(node.right, true) ? timer("inject") : migration("inject");
    return null;
  }
  if (node.type !== "CallExpression" && node.type !== "OptionalCallExpression")
    return null;
  const callee = unwrap(node.callee);
  if (!isMember(callee)) return null;
  const receiver = unwrap(callee.object);
  if (receiver.type !== "Identifier" || !isContext(receiver)) return null;
  const method = name(callee);
  if (method === "on" || method === "once") {
    const options = unwrap(node.arguments[2]);
    if (
      options?.type !== "BooleanLiteral" ||
      node.arguments.slice(0, 2).some((n) => n.type === "SpreadElement")
    )
      return null;
    return {
      service: "context",
      method,
      message: options.value
        ? "Cordis 不再将布尔值 true 解释为前置监听。请将第三个参数改为 EventOptions 对象 { prepend: true }。"
        : "Cordis 的 EventOptions 不接受布尔值 false。普通监听请省略第三个参数。",
    };
  }
  if (
    ["inject", "get", "set", "provide", "isolate", "intercept"].includes(method)
  ) {
    if (timerKey(node.arguments[0], method === "inject")) return timer(method);
    if (oldKey(node.arguments[0], method === "inject"))
      return migration(method);
  }
  return null;
}
