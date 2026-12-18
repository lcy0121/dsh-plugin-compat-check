/** Owned host fixture: continuous runtime writes plus the real tool pipeline. */
import fs from "node:fs";
import { ownedRejection } from "./owned-route.mjs";
import path from "node:path";
import assert from "node:assert/strict";
import { refreshVisibleReport } from "./browser-session.mjs";
import { TOOL_VERSION } from "../lib/version.mjs";
import { registryHosts } from "./owned-tool-invocation.mjs";

export function installIssue023Fixture(
  profile,
  { hostVersion = "0.2.1-rc.5", agentPreset, hostModule } = {},
) {
  const registry = registryHosts.includes(hostVersion);
  if (registry) agentPreset ??= "standard";
  if (registry && !path.isAbsolute(hostModule ?? ""))
    throw Error("The owned fixture requires the selected host module");
  const dir = path.join(profile, "node_modules/@acceptance/issues023");
  fs.mkdirSync(path.join(dir, "state"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "@acceptance/issues023",
      version: "1.0.0",
      type: "module",
      main: "index.js",
      exports: {
        ".": "./index.js",
        "./package.json": "./package.json",
        "./cordis.patch.yml": "./cordis.patch.yml",
      },
      dsh: { bundle: { patch: "./cordis.patch.yml" } },
    }),
  );
  fs.writeFileSync(
    path.join(dir, "cordis.patch.yml"),
    '- insert:\n    - id: acceptance-issues023\n      name: "@acceptance/issues023"\n',
  );
  fs.copyFileSync(
    new URL("./owned-tool-invocation.mjs", import.meta.url),
    path.join(dir, "owned-tool-invocation.mjs"),
  );
  if (registry)
    fs.copyFileSync(
      new URL("./registry-tool-checks.mjs", import.meta.url),
      path.join(dir, "registry-tool-checks.mjs"),
    );
  fs.writeFileSync(
    path.join(dir, "index.js"),
    `import fs from 'node:fs';
import {invokeOwnedTool} from './owned-tool-invocation.mjs';
${ownedRejection}
${
  registry
    ? `import {createRequire} from 'node:module';
import {registryChecks} from './registry-tool-checks.mjs';
import {pathToFileURL} from 'node:url';
const {ToolStep}=await import(pathToFileURL(createRequire(${JSON.stringify(hostModule)}).resolve('@deepseek-ai/dsh-tools/pipeline')).href);`
    : "const ToolStep=undefined;"
}
export const inject=${JSON.stringify(["tools", "webServer", "connection", "agents", ...(registry ? ["agentPresets", "skills"] : agentPreset === undefined ? [] : ["agentPresets"])])};
export function apply(ctx){
 const root=${JSON.stringify(dir)};let writes=0;let agentHandle;
 const check=ToolStep?registryChecks(ctx,ToolStep,${JSON.stringify(profile)},${JSON.stringify(hostVersion)}):null;
 const ownedAgent=()=>agentHandle??=ctx.agents.create({sessionId:'owned-issue023',meta:${JSON.stringify({ cwd: profile, ...(agentPreset === undefined ? {} : { agentPreset }) })}${agentPreset === undefined ? "" : ",setup:async(agentCtx)=>{await ctx.agentPresets.mount(agentCtx," + JSON.stringify(agentPreset) + ");agentCtx.tools.restrict({allow:" + JSON.stringify(registry ? ["compat_check", "skill"] : ["compat_check"]) + "});}"}});
 ctx.effect(()=>async()=>{if(agentHandle)await (await agentHandle).dispose()});
 const write=()=>{const tmp=root+'/state/next.tmp';fs.writeFileSync(tmp,JSON.stringify({writes:++writes}));fs.renameSync(tmp,root+'/state/video-usage.json')};
 write();let timer;ctx.effect(()=>()=>clearInterval(timer));
 ctx.effect(()=>ctx.webServer.register({kind:'exact',path:'/acceptance/issues023',auth:'required',async handler(req,res,peer){
  const denied=ownedRejection(ctx.connection,req,peer);if(denied!==undefined){res.writeHead(denied);res.end('{}');return;}
  if(req.method!=='GET'||req.headers['x-dsh-compat-request']!=='1'){res.writeHead(403);res.end('{}');return;}
  const mode=new URL(req.url,'http://localhost').searchParams.get('mode');
  if(mode==='start'||mode==='stop'){clearInterval(timer);if(mode==='start')timer=setInterval(write,25);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({writes}));return;}
  if(check&&['registry','registry-disabled','registry-restored'].includes(mode)){
    try{const receipt=await check(mode,(await ownedAgent()).agent);res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(receipt))}
    catch(e){res.writeHead(500);res.end(JSON.stringify({error:String(e.stack).slice(0,1200)}))}
    return;
  }
  if(!['noarg','ordinary','failure','upgrade'].includes(mode)){res.writeHead(400);res.end('{}');return;}
  const before=writes;
  try{const agent=(await ownedAgent()).agent;let executorSchemas=null;const result=await invokeOwnedTool({tools:ctx.tools,ToolStep,onDeclarations(names){executorSchemas=names},hostVersion:${JSON.stringify(hostVersion)},agent,callId:'issue023-'+mode,name:'compat_check',arguments:mode==='noarg'?undefined:mode==='failure'?{profile:'missing-issue023'}:mode==='upgrade'?{upgradeTo:'0.2.1-rc.3'}:{},signal:AbortSignal.timeout(25000)});
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({before,after:writes,executorSchemas,result}));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:String(e)}))}
 }}));
}`,
  );
  const file = path.join(profile, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file));
  pkg.dependencies["@acceptance/issues023"] = "file:" + dir;
  pkg.dsh.profile.bundles.push("@acceptance/issues023");
  fs.writeFileSync(file, JSON.stringify(pkg));
}

export async function verifyRegistry({ url, headers, hostVersion }, mode) {
  const response = await fetch(
    new URL("/acceptance/issues023?mode=" + mode, url),
    {
      headers,
      signal: AbortSignal.timeout(90000),
    },
  );
  const body = await response.text();
  assert.equal(response.status, 200, body.slice(0, 1200));
  const result = JSON.parse(body);
  validateRegistry(result, mode, hostVersion);
  return result;
}

export function validateRegistry(result, mode, hostVersion) {
  assert(
    registryHosts.includes(hostVersion),
    "select a reviewed registry host",
  );
  assert.equal(result?.hostVersion, hostVersion);
  assert(["registry", "registry-disabled", "registry-restored"].includes(mode));
  assert.equal(result?.mode, mode);
  assert.equal(result.skill, mode !== "registry-disabled");
  for (const root of ["native", "ptc"]) {
    if (mode === "registry-disabled")
      assert.deepEqual(result[root], { unloaded: true });
    else if (mode === "registry-restored")
      assert.deepEqual(result[root], { version: TOOL_VERSION, restored: true });
    else
      assert.deepEqual(result[root], {
        version: TOOL_VERSION,
        ordinary: true,
        preview: true,
        target: registryHosts.find((v) => v !== hostVersion),
        skillRead: true,
        argumentsRejected: true,
        structuredError: true,
        cancelled: true,
      });
  }
}

export async function verifyIssue023({
  url,
  headers,
  profile,
  chrome,
  evalx,
  poll,
}) {
  const invoke = async (mode) => {
    const response = await fetch(
      new URL("/acceptance/issues023?mode=" + mode, url),
      {
        headers,
        signal: AbortSignal.timeout(30000),
      },
    );
    const text = await response.text();
    assert.equal(
      response.status,
      200,
      `issue023 ${mode}: ${response.status} ${text.slice(0, 1000)}`,
    );
    const receipt = JSON.parse(text);
    if (mode === "start" || mode === "stop") return receipt;
    assert.equal(receipt.result.isError, false, JSON.stringify(receipt.result));
    assert.equal(receipt.result.value.toolVersion, TOOL_VERSION);
    return receipt;
  };
  let first, cached;
  await invoke("start");
  try {
    const noarg = await invoke("noarg");
    assert.equal(noarg.result.value.ok, true, noarg.result.value.error);
    first = await invoke("ordinary");
    assert.equal(first.result.value.ok, true, first.result.value.error);
    assert.equal(
      fs.realpathSync(first.result.value.nodeModules),
      fs.realpathSync(path.join(profile, "node_modules")),
    );
    const panel = await refreshVisibleReport(chrome, evalx, poll);
    assert.equal(panel.ok, true, panel.error);
    assert.equal(
      fs.realpathSync(panel.nodeModules),
      fs.realpathSync(first.result.value.nodeModules),
    );
    cached = await invoke("ordinary");
    assert.equal(cached.result.value.ok, true, cached.result.value.error);
    assert.equal(cached.result.value.cache?.hit, true);
    assert.equal(cached.result.value.cache?.stale, false);
    assert(
      cached.after > first.before,
      "runtime writes must overlap the tool and panel checks",
    );
  } finally {
    await invoke("stop");
  }
  const failure = await invoke("failure");
  assert.equal(failure.result.value.ok, false);
  assert.equal(failure.result.value.exitCode, 3);
  const upgrade = await invoke("upgrade");
  assert.equal(upgrade.result.value.ok, true, upgrade.result.value.error);
  assert.equal(upgrade.result.value.report, null);
  assert(upgrade.result.value.upgradePreview);
  return {
    realHost: true,
    installedArtifact: true,
    strictToolPipeline: true,
    noArgumentTool: true,
    activeProfile: true,
    settingsProfile: true,
    runtimeWrites: cached.after - first.before,
    cachedWithoutInvalidation: true,
    explicitFailure: true,
    staticUpgrade: true,
    scope:
      "Owned private profile and synthetic 25ms state writer; no Windows or user-site confirmation.",
  };
}
