/** Reduce only reviewed interaction arguments to small enums. The extractor
 * discards all question text, overlay keys, callback source and data values. */
const unknown = "unknown";
const valid = "valid";
const invalid = "invalid";
const absent = "absent";
const duration = (n) =>
  Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647 ? valid : invalid;
const provedObject = (value, generation) =>
  value?.kind === "object" &&
  !value.opaque &&
  !value.fields.has("__proto__") &&
  value.semanticGeneration === generation;
const literalFields = (node) => {
  if (node?.type !== "ObjectExpression" || node.properties.length > 64)
    return null;
  const fields = new Map();
  for (const p of node.properties) {
    if (
      p.computed ||
      p.type === "SpreadElement" ||
      p.kind === "get" ||
      p.kind === "set"
    )
      return null;
    const key = p.key.name ?? p.key.value;
    if (key === "__proto__") return null;
    fields.set(key, p.type === "ObjectMethod" ? p : p.value);
  }
  return fields;
};
function scalarType(node) {
  switch (node?.type) {
    case "NumericLiteral":
      return "number";
    case "UnaryExpression":
      return ["+", "-"].includes(node.operator) &&
        node.argument.type === "NumericLiteral"
        ? "number"
        : unknown;
    case "StringLiteral":
      return "string";
    case "BooleanLiteral":
      return "boolean";
    case "ObjectExpression":
      return "object";
    case "NullLiteral":
    case "ArrayExpression":
    case "BigIntLiteral":
      return invalid;
    case "ObjectMethod":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      return "function";
    default:
      return unknown;
  }
}
const checkType = (node, types) => {
  if (!node) return invalid;
  const type = scalarType(node);
  return type === unknown ? unknown : types.includes(type) ? valid : invalid;
};
// A literal object that could not be unpacked (spread, getter, computed key,
// or budget limit) cannot prove the required inner fields.
const opaqueRecord = (node) =>
  checkType(node, ["object"]) === invalid ? invalid : unknown;
const combine = (states) =>
  states.includes(invalid)
    ? invalid
    : states.includes(unknown)
      ? unknown
      : valid;

function questionOptions(request, node, unboundUndefined, generation) {
  if (!provedObject(request, generation))
    return { timeout: unknown, wait: unknown };
  const fields = request.node === node && literalFields(node);
  const classify = (name) => {
    if (!request.fields.has(name)) return absent;
    const value = request.fields.get(name);
    if (value?.semanticGeneration === generation) {
      if (value.kind === "constant")
        return name === "timeoutMs" ? duration(value.value) : invalid;
      if (provedObject(value, generation))
        return name === "wait" && value.fields.has("callId") ? valid : invalid;
    }
    const literal = fields && fields.get(name);
    if (literal && unboundUndefined(literal)) return absent;
    if (literal && [invalid, "function"].includes(scalarType(literal)))
      return invalid;
    return unknown;
  };
  return { timeout: classify("timeoutMs"), wait: classify("wait") };
}

/** Inspect a direct callback argument only. A body with rebinding, branching
 * or indirection does not prove which function ran or which snapshot it sent. */
function callbackArguments(fn, prop, factoryName) {
  if (!fn || fn.generator || fn.params.length > 2) return null;
  const parameter = fn.params[prop ? 0 : 1];
  if (!parameter) return null;
  const direct =
    prop && parameter.type === "ObjectPattern"
      ? parameter.properties.find(
          (p) => !p.computed && (p.key?.name ?? p.key?.value) === prop,
        )?.value
      : parameter;
  if (direct?.type !== "Identifier") return null;
  const body = fn.body;
  if (
    body.type === "BlockStatement" &&
    (body.body.length > 16 ||
      body.body.some((n) => n.type === "FunctionDeclaration"))
  )
    return null;
  const first = body.type === "BlockStatement" ? body.body[0] : body;
  const call =
    first?.type === "ReturnStatement"
      ? first.argument
      : first?.type === "ExpressionStatement"
        ? first.expression
        : first;
  if (
    call?.type !== "CallExpression" ||
    call.arguments.length > 4 ||
    call.arguments.some((arg) => arg.type === "SpreadElement")
  )
    return null;
  const callee = call.callee;
  if (prop && parameter.type === "Identifier") {
    if (
      callee.type !== "MemberExpression" ||
      callee.computed ||
      callee.property.name !== prop ||
      callee.object.type !== "Identifier" ||
      callee.object.name !== direct.name
    )
      return null;
  } else if (callee.type !== "Identifier" || callee.name !== direct.name)
    return null;
  if (factoryName && call.arguments[0]?.value !== factoryName) return null;
  return call.arguments;
}

function overlaySnapshot(fn) {
  const args = callbackArguments(fn);
  if (!args) return unknown;
  if (!args.length) return absent;
  const fields = literalFields(args[0]);
  if (!fields) return opaqueRecord(args[0]);
  const data = literalFields(fields.get("data"));
  const values = data
    ? [...data.values()].map((n) =>
        checkType(n, ["string", "number", "boolean"]),
      )
    : [opaqueRecord(fields.get("data"))];
  if (fields.has("rect")) {
    const rect = literalFields(fields.get("rect"));
    if (rect) {
      for (const key of ["x", "y", "width", "height"])
        values.push(checkType(rect.get(key), ["number"]));
    } else values.push(opaqueRecord(fields.get("rect")));
  }
  return combine(values);
}

function fieldType(object, name, expected, generation) {
  if (!object.fields.has(name)) return invalid;
  const value = object.fields.get(name);
  if (value?.kind === "function")
    return expected === "function" && !value.node.async && !value.node.generator
      ? valid
      : invalid;
  if (value?.semanticGeneration !== generation) return unknown;
  if (value.kind === "constant")
    return typeof value.value === expected ? valid : invalid;
  return provedObject(value, generation) ? invalid : unknown;
}

export function captureInteractionArguments(
  service,
  method,
  values,
  nodes,
  unboundUndefined,
  generation,
) {
  const questions =
    service === "userQuestions" && ["ask", "askTimed"].includes(method);
  const overlay = service === "appCastOverlays" && method === "register";
  if (!questions && !overlay) return null;
  if (nodes.some((n) => n.type === "SpreadElement")) return { kind: unknown };
  if (questions) {
    const request = questionOptions(
      values[0],
      nodes[0],
      unboundUndefined,
      generation,
    );
    const timeout = values[2];
    const foreground =
      !nodes[2] || unboundUndefined(nodes[2])
        ? invalid
        : timeout?.kind === "constant" &&
            timeout.semanticGeneration === generation
          ? duration(timeout.value)
          : scalarType(nodes[2]) === unknown
            ? unknown
            : invalid;
    return {
      kind: "question",
      ...request,
      ...(method === "askTimed" && { foreground }),
    };
  }
  const source = values[0];
  if (!provedObject(source, generation)) return { kind: unknown };
  const watch = fieldType(source, "watch", "function", generation);
  return {
    kind: "overlay-source",
    source: combine([fieldType(source, "key", "string", generation), watch]),
    snapshot:
      watch === valid
        ? overlaySnapshot(source.fields.get("watch").node)
        : unknown,
  };
}

export function captureInteractionSlot(name, method, values, generation) {
  if (method === "registerFactory")
    return {
      kind:
        name === "conversation.approval.card" ? "approval-card" : "other-slot",
    };
  if (name === "app-cast.overlay") {
    return {
      kind: "overlay-entry",
      key: fieldType(values[0], "key", "string", generation),
    };
  }
  if (name !== "conversation.composer") return null;
  const fn = values[1]?.kind === "function" ? values[1].node : null;
  const args = callbackArguments(
    fn,
    "renderFactorySlot",
    "conversation.approval.card",
  );
  if (!args) {
    // Most composer registrations are unrelated. A question-card hook on
    // the component's own props is the extra identity required here.
    if (callbackArguments(fn, "useQuestionCard"))
      return { kind: "question-card" };
    return null;
  }
  const props = literalFields(args[1]);
  if (!props) return { kind: "approval-card", countdown: unknown };
  if (!props.has("rejectCountdown"))
    return { kind: "approval-card", countdown: absent };
  const value = props.get("rejectCountdown");
  const fields = literalFields(value);
  const countdown = fields
    ? combine([
        checkType(fields.get("remainingMs"), ["number"]),
        checkType(fields.get("onClear"), ["function"]),
      ])
    : opaqueRecord(value);
  return { kind: "approval-card", countdown };
}

/** A type violation is a static risk. The host may still accept plain JS. */
export function checkInteraction({
  site,
  api,
  context,
  baseline,
  version,
  findings,
  limitations,
}) {
  const args = site.semanticArguments;
  const host = site.sides?.includes("host");
  const client = site.sides?.includes("client");
  const notices = baseline.interactionNotices;
  const advise = (notice) =>
    limitations.push(`迁移提示：${context}；${notice.message}`);
  const uncertain = () =>
    limitations.push(
      `参数未能静态确定：${context}；动态参数或回调无法证明交互契约是否满足`,
    );
  const risk = (option, impact, notice, category = "api-argument-invalid") => {
    const side = site.service === "slots" ? "client" : "host";
    const key = notice
      ? "interactionNotices." + notice
      : notices
        ? "migrationNotices.host:" + api
        : "questionRequest";
    const provenance = notice
      ? notices[notice]
      : notices
        ? baseline.migrationNotices["host:" + api]
        : baseline.questionRequest;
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
      impact,
      basis: "按目标版本固定源码核对交互契约。未执行插件或验证业务结果。",
      ruleSource: "rule",
      ruleRef: `apiSemantics.baselines.${version}.${key}`,
      evidence: {
        dshVersion: version,
        side,
        option,
        sourceArchiveSha256: baseline.sourceArchiveSha256,
        source: provenance.source,
      },
    });
  };
  if (
    host &&
    (api === "userQuestions.ask" || api === "userQuestions.askTimed")
  ) {
    if (args?.kind !== "question") return uncertain();
    const { timeout, wait, foreground } = args;
    const present = (value) => value === valid || value === invalid;
    if (!notices) {
      if (present(timeout))
        risk(
          "timeoutMs",
          "此版本的请求对象不支持 timeoutMs，不能依赖它结束阻塞提问。",
          null,
          "api-option-unsupported",
        );
    } else if (api === "userQuestions.askTimed") {
      if (present(timeout) || present(wait))
        risk(
          present(timeout) ? "timeoutMs" : "wait",
          "askTimed 的请求对象不能提供 timeoutMs 或 wait。请用第三个参数指定等待时长。",
        );
    } else if (present(timeout) && present(wait)) {
      risk("timeoutMs", "阻塞式 ask 的 timeoutMs 与 wait 不能同时提供。");
    } else if (timeout === invalid)
      risk("timeoutMs", "timeoutMs 必须是 1 到 2147483647 之间的整数。");
    else if (wait === invalid)
      risk("wait", "wait 须为含 callId 的对象，也可省略。");
    if (foreground === invalid)
      risk("timeoutMs", "askTimed 第三个参数须为 1 到 2147483647 之间的整数。");
    if ([timeout, wait, foreground].includes(unknown)) uncertain();
    return;
  }
  if (!notices) return;
  if (
    (host && (api === "tools.register" || api === "tools.execute")) ||
    (client &&
      api === "uiWorkspace.startSession" &&
      args?.fields?.agentPreset?.chat)
  )
    advise(notices.chat);
  if (host && api === "appCastOverlays.register") {
    if (args?.kind !== "overlay-source") return uncertain();
    if (args.source === invalid)
      risk("source", "AppCast 叠层来源须提供字符串 key 和 watch 函数。");
    if (args.snapshot === invalid)
      risk(
        "data",
        "叠层 data 的值限字符串、数字或布尔值。可选 rect 需提供数字 x、y、width 和 height。",
      );
    if (
      args.source === unknown ||
      (args.source === valid && args.snapshot === unknown)
    )
      uncertain();
  }
  if (!client || !["slots.register", "slots.registerFactory"].includes(api))
    return;
  if (args?.kind === "overlay-entry") {
    advise(notices.overlay);
    if (args.key === invalid)
      risk(
        "key",
        "app-cast.overlay 需要与宿主来源匹配的字符串 key。",
        "overlay",
      );
    if (args.key === unknown) uncertain();
  }
  if (args?.kind === "question-card") advise(notices.questionCard);
  if (args?.kind === "approval-card") {
    advise(notices.approvalCard);
    if (args.countdown === invalid)
      risk(
        "rejectCountdown",
        "rejectCountdown 须同时提供数字 remainingMs 和函数 onClear，也可省略。",
        "approvalCard",
      );
    if (args.countdown === unknown) uncertain();
  }
}
