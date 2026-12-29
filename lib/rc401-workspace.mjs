// Reviewed against the dsh-v0.4.0-rc.1 workspace, session and Forge guides.
// The generated host catalogue flattens Forge subservices. A listed method
// alone cannot prove that ctx.forge.<method> is callable.
const forgeMoves = new Map();
for (const [domain, methods] of Object.entries({
  status: "watch watchBrief latest refresh expectChange fetchChecks",
  actions:
    "markReady merge changeState setAutoMerge updateBranch rerunChecks requestReviews reviewerCandidates",
  code: "diff fileText fileUrl mergeBase commits compare",
  review:
    "readReview:read writeReview:write submitReview:submit viewedFiles setViewed",
  discussion: "readDescription readActivity addComment",
  viewer: "viewerSources:sources listForViewer:list countForViewer:count",
})) {
  for (const entry of methods.split(" ")) {
    const [old, name = old] = entry.split(":");
    forgeMoves.set(old, { domain, name });
  }
}
const movedWorktree = new Set([
  "worktreeCleanup",
  "worktreeBases",
  "cancelWorktree",
  "stopCreation",
  "retryWorktree",
  "continueInProject",
]);
const fileMethods = new Set([
  "read",
  "readBytes",
  "stat",
  "list",
  "search",
  "changes",
]);
const isCall = (n) =>
  n?.type === "CallExpression" || n?.type === "OptionalCallExpression";
const member = (n) =>
  n?.type === "MemberExpression" || n?.type === "OptionalMemberExpression";
const literal = (n) => (n?.type === "StringLiteral" ? n.value : undefined);
const key = (n) => (n.computed ? literal(n.property) : n.property.name);
const property = (p) =>
  literal(p.key) ?? (!p.computed ? p.key?.name : undefined);
const unwrap = (n) => {
  while (
    [
      "TSAsExpression",
      "TSNonNullExpression",
      "TSSatisfiesExpression",
      "ParenthesizedExpression",
    ].includes(n?.type)
  )
    n = n.expression;
  return n;
};

// A spread or unknown key can supply or override any property. Do not infer
// an absent field from an open object or expose any path or session value.
function fields(node) {
  const n = unwrap(node);
  if (n?.type !== "ObjectExpression") return null;
  const values = new Map();
  for (const p of n.properties) {
    const k = property(p);
    if (p.type !== "ObjectProperty" || k === undefined) return null;
    values.set(k, unwrap(p.value));
  }
  return values;
}

const absolute = (path) =>
  !path.includes("\0") &&
  (path.startsWith("/") ||
    path.startsWith("\\\\") ||
    /^[a-z]:[\\/]/i.test(path));
function locationIssue(method, args) {
  if (args[0]?.type === "SpreadElement") return;
  const location = unwrap(args[1]);
  const values = fields(location);
  if (literal(location) !== undefined || (values && !values.has("path"))) {
    return "文件坐标改用 { path, hostId? }。远程文件应携带目标 hostId，不能只传路径。";
  }
  const hostId = literal(values?.get("hostId"));
  if (hostId === "" || hostId?.includes("\0"))
    return "hostId 需为非空且不含空字符的主机 ID；本机可省略。";
  const path = literal(values?.get("path"));
  if (method === "readBytes" && args.length >= 3) {
    const options = fields(args[2]);
    if (!options) return;
    if (options.has("baseFile")) {
      const base = literal(options.get("baseFile"));
      if (base !== undefined && !absolute(base))
        return "readBytes 的 options.baseFile 必须是绝对路径。";
      return;
    }
  }
  if (path !== undefined && !absolute(path))
    return "WorkspaceLocation.path 须为绝对路径。仅 readBytes 指定绝对 options.baseFile 时可用相对路径。";
}

function stopIssue(method, args) {
  if (literal(args[0]) !== "workspace/session-stop") return;
  if (method === "on" || method === "once") {
    const param = args[1]?.params?.[0];
    if (
      param?.type !== "ObjectPattern" ||
      !param.properties.some((p) => property(p) === "sessionId")
    )
      return;
  } else if (method === "parallel" || method === "emit") {
    const request = fields(args[1]);
    if (!request?.has("sessionId") || request.has("sessionIds")) return;
  } else return;
  return "workspace/session-stop 改用 { sessionIds }，须逐个停止任务并释放会话资源。";
}

function workspaceProperty(node, isContext) {
  const method = key(node);
  if (method !== "path" && method !== "status") return null;
  let receiver = unwrap(node.object);
  if (receiver?.type === "AwaitExpression")
    receiver = unwrap(receiver.argument);
  if (!isCall(receiver)) return null;
  const call = receiver.callee;
  if (
    !member(call) ||
    !["get", "resolveBySession", "resolveByPath", "create"].includes(key(call))
  )
    return null;
  const registry = call.object;
  if (
    !member(registry) ||
    key(registry) !== "workspaceRegistry" ||
    !isContext(registry.object)
  )
    return null;
  return {
    service: "workspaceRegistry",
    method,
    message:
      "Workspace 已移除 path 和 status()。按 workspaceId 查工作区，用 environments.mainDirectory(defaultEnvironmentId) 取主目录，不按名称或路径推断归属。",
  };
}

export function inspectWorkspace(node, isContext) {
  if (member(node)) return workspaceProperty(node, isContext);
  if (!isCall(node) || !member(node.callee)) return null;
  const method = key(node.callee);
  if (!method) return null;
  const receiver = unwrap(node.callee.object);
  const args = node.arguments;
  if (receiver?.type === "Identifier" && isContext(receiver)) {
    const message = stopIssue(method, args);
    return message ? { service: "workspace", method, message } : null;
  }
  if (!member(receiver)) return null;
  const service = key(receiver);
  const owner = unwrap(receiver.object);
  const remote = member(owner) && key(owner) === "remote";
  const root = remote ? owner.object : owner;
  if (root?.type !== "Identifier" || !isContext(root)) return null;
  const issue = (message) => (message ? { service, method, message } : null);

  if (service === "workspaceFiles" && fileMethods.has(method))
    return issue(locationIssue(method, args));
  if (
    service === "forgePanel" &&
    (movedWorktree.has(method) ||
      (method === "requestWorktree" &&
        args.length === 3 &&
        !args.some((a) => a.type === "SpreadElement")))
  )
    return issue(
      `新建工作树改用 worktreeUi.${method}，原 forgePanel 只保留单参数请求和恢复入口。`,
    );
  if (remote && service !== "session") return null;
  if (service === "forge") {
    const move = forgeMoves.get(method);
    if (move)
      return issue(
        `改用 ctx.forge.${move.domain}.${move.name}，同时注入 forge 和 forge:${move.domain}。`,
      );
  }
  if (
    (remote && service === "session") ||
    service === "sessionController" ||
    service === "sessions"
  ) {
    if (method === "search")
      return issue(
        "会话搜索改用 searchStream，逐批消费 matches 并读取 done。需要已归档会话时指定 archived: 'include'。",
      );
    if (
      service !== "sessions" &&
      method === "fork" &&
      (literal(args[0]) !== undefined ||
        fields(args[0])?.has("sessionId") === false)
    )
      return issue(
        "fork 接收 { sessionId, atSeq?, allowMigration? }，宿主自定义分支计划使用 sessionController.forkSession(sessionId, plan)。",
      );
    if (
      service === "sessionController" &&
      method === "forkSession" &&
      args.length < 2 &&
      !args.some((a) => a.type === "SpreadElement")
    )
      return issue(
        "forkSession 需要 sessionId 和分支规划函数；普通分支使用 fork({ sessionId })。",
      );
  }
  if (
    service === "sessionPersistence" &&
    method === "reserveDeletion" &&
    args.length === 0
  )
    return issue(
      "先核对 capabilities().delete，再传会话 ID 调用 reserveDeletion(id)，并删除或释放预留。",
    );
  return null;
}
