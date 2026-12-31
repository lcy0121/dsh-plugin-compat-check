/** Acceptance dispatch goes through the selected root and the host pipeline.
 * Copied next to private fixtures without bundling any host dependencies. */
export const registryHosts = Object.freeze([
  "0.3.0-rc.2",
  "0.3.0-rc.3",
  "0.3.0-rc.4",
  "0.3.0-rc.5",
  "0.4.0-rc.1",
  "0.4.0-rc.2",
]);

function readInspection(result, callId) {
  const { logs, outputTruncated } = result.value ?? {};
  if (
    outputTruncated ||
    !Array.isArray(logs) ||
    logs.length !== 1 ||
    typeof logs[0] !== "string"
  )
    throw new Error("Owned PTC inspection missing, ambiguous or truncated");
  const inspected = JSON.parse(logs[0]);
  if (inspected?.callId !== callId || !Object.hasOwn(inspected, "value"))
    throw new Error("Owned PTC inspection missing correlated value");
  return inspected.value;
}

export async function invokeOwnedTool({
  tools,
  hostVersion,
  agent,
  callId,
  name,
  arguments: args,
  signal,
  modelSelection,
  ToolStep,
  onDeclarations,
  programLanguage = "typescript",
}) {
  if (!/^\d+\.\d+\.\d+(?:[-+].*)?$/.test(hostVersion ?? ""))
    throw new Error("Owned tool invocation requires an explicit host version");
  const [major, minor] = hostVersion.split(".").map(Number);
  if (
    (major === 0 && minor < 2) ||
    (major === 0 && minor === 2 && /^0\.2\.[01](?:-|$)/.test(hostVersion))
  )
    return tools.execute({
      callId,
      name,
      arguments: args ?? {},
      signal,
      parent: Symbol("owned-acceptance"),
    });
  if (!agent) throw new Error("Batch tool invocation requires its owned Agent");
  const registry = registryHosts.includes(hostVersion);
  let names, toolStep, toolSet;
  try {
    if (registry) {
      if (!ToolStep?.capture)
        throw new Error("Owned registry requires ToolStep.capture");
      toolStep = ToolStep.capture(tools, agent);
      names = toolStep.declarations.map((t) => t.name);
    } else {
      const executor = tools.selectExecutor(agent);
      toolSet = await tools.resolve({
        agent,
        signal,
        modelSelection: modelSelection ?? agent.model?.current(),
      });
      if (!tools.executable(name, agent, toolSet))
        throw new Error(`Owned tool ${name} is not admitted`);
      names = executor
        .describe(tools.definitions?.(agent, toolSet) ?? [])
        .schemas.map((s) => s.name);
    }
    onDeclarations?.([...names]);
    const ptc = names.length === 1 && names[0] === "run_code";
    if (!ptc && !names.includes(name))
      throw new Error(`Selected executor does not expose ${name}`);
    if (ptc && programLanguage !== "typescript")
      throw new Error(
        "Owned PTC invocation supports the TypeScript runtime only",
      );
    const programCall =
      ptc &&
      `await tools[${JSON.stringify(name)}](${JSON.stringify(args ?? {})})`;
    const block = {
      id: callId,
      name: ptc ? "run_code" : name,
      arguments: ptc
        ? JSON.stringify({
            description: `Owned acceptance: ${name}`,
            // Registry PTC discards completion values. Inspect a single JSON
            // string to keep the structured result instead of its rendered text.
            code: registry
              ? `inspect(JSON.stringify({callId:${JSON.stringify(callId)},value:${programCall}}));`
              : `return ${programCall};`,
          })
        : args === undefined
          ? ""
          : JSON.stringify(args),
    };
    const batch = await tools.execute({
      calls: [block],
      agent,
      ...(registry ? { toolStep } : { toolSet }),
      signal,
    });
    if (
      !Array.isArray(batch?.results) ||
      batch.results.length !== 1 ||
      batch.results[0].callId !== callId ||
      typeof batch.results[0].result?.isError !== "boolean"
    )
      throw new Error(
        "Owned tool batch must settle exactly one correlated result",
      );
    const result = batch.results[0].result;
    if (!ptc || result.isError) return result;
    if (registry) return { ...result, value: readInspection(result, callId) };
    if (!Object.hasOwn(result.value ?? {}, "result"))
      throw new Error("Owned PTC transport missing capability result");
    return { ...result, value: result.value.result };
  } finally {
    toolSet?.dispose();
  }
}
