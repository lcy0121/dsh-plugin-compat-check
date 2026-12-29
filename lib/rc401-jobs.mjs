// Only direct module bindings prove that these are DSH jobs, not namesakes.
const indices = new WeakMap();
const legacyTypes = [
  "registered",
  "progress",
  "stopping",
  "removed",
  "settled",
  "output",
];
function jobSites(program) {
  const sites = new WeakMap();
  indices.set(program, sites);
  const imports = new Map();
  for (const stmt of program.body) {
    if (
      stmt.type !== "ImportDeclaration" ||
      stmt.source.value !== "@deepseek-ai/dsh-jobs"
    )
      continue;
    for (const binding of stmt.specifiers) {
      const name =
        binding.type === "ImportDefaultSpecifier"
          ? "JobRegistry"
          : binding.imported?.name;
      if (name === "JobRegistry" || name === "JobEvent")
        imports.set(binding.local.name, name);
    }
  }
  if (!imports.size) return sites;
  function examine(node) {
    if (!node) return;
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      if (
        node.abstract ||
        node.declare ||
        imports.get(node.superClass?.name) !== "JobRegistry"
      )
        return;
      for (const field of node.body.body) {
        if (field.static) continue;
        if (field.computed && field.key?.type !== "StringLiteral") return;
        if ((field.key?.name ?? field.key?.value) === "detach") return;
      }
      sites.set(node, {
        service: "jobs",
        method: "detach",
        message:
          "JobRegistry 的具体子类需实现 detach(id, caller?)，校验会话归属，仅在首次解除附着时发出 detached 事件。",
      });
      return;
    }
    if (
      ![
        "FunctionDeclaration",
        "FunctionExpression",
        "ArrowFunctionExpression",
      ].includes(node.type) ||
      node.body?.type !== "BlockStatement"
    )
      return;
    const events = new Set(
      node.params
        .filter(
          (p) =>
            p.type === "Identifier" &&
            imports.get(p.typeAnnotation?.typeAnnotation?.typeName?.name) ===
              "JobEvent",
        )
        .map((p) => p.name),
    );
    if (!events.size) return;
    for (const stmt of node.body.body) {
      if (stmt.type !== "SwitchStatement") continue;
      const d = stmt.discriminant;
      if (
        d.type !== "MemberExpression" ||
        d.computed ||
        d.property.name !== "type" ||
        !events.has(d.object.name)
      )
        continue;
      const cases = new Set(stmt.cases.map((c) => c.test?.value));
      if (!cases.has("detached") && legacyTypes.every((key) => cases.has(key)))
        sites.set(stmt, {
          service: "jobs",
          method: "detached",
          message:
            "JobEvent 新增 detached。请在现有分支中处理后台任务转入事件；只消费输出时可显式忽略。",
        });
    }
  }
  for (const stmt of program.body) {
    const node = stmt.declaration ?? stmt;
    if (node.type === "VariableDeclaration")
      for (const d of node.declarations) examine(d.init);
    else examine(node);
  }
  return sites;
}
export function inspectJobs(node, _isContext, program) {
  if (
    !program ||
    !["ClassDeclaration", "ClassExpression", "SwitchStatement"].includes(
      node.type,
    )
  )
    return null;
  return (indices.get(program) ?? jobSites(program)).get(node) ?? null;
}
