/** Default installation checks have no action labels and never affect FP/FN.
 * DSH must itself reject the exact version before writing the package tree. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { isolatedEnvironment } from "../lib/execution-environment.mjs";
import { command } from "../lib/probe-runner.mjs";

const present = (file) =>
  fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rejected = (key, version) =>
  "dsh: installation rejected: Plugin " +
  key +
  " is incompatible with dsh " +
  version +
  ": requirements ";
const inactive = "Exact-version exemption: not active.";
const unchanged = "dsh: nothing was installed.";

export function validateAdmission(row, pin, version) {
  const key = pin.package + "@" + pin.version;
  if (
    pin.admission !== "version-rejected" ||
    pin.cases.length ||
    row?.kind !== "plugin-compat-check/default-admission" ||
    row.schemaVersion !== 1 ||
    row.suite !== pin.suite ||
    row.target !== key ||
    row.dshVersion !== version ||
    typeof row.sampleId !== "string" ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.sampleId) ||
    typeof row.observedAt !== "string" ||
    !Number.isFinite(Date.parse(row.observedAt)) ||
    !Number.isInteger(row.exitCode) ||
    row.exitCode <= 0 ||
    typeof row.diagnostic !== "string" ||
    !row.diagnostic.startsWith(rejected(key, version)) ||
    !row.diagnostic.includes(inactive) ||
    !row.diagnostic.endsWith(unchanged) ||
    !/^[a-f0-9]{64}$/.test(row.before) ||
    row.before !== row.after ||
    row.moduleAbsent !== true ||
    row.privateRootRemoved !== true
  )
    throw Error("Missing or inconsistent exact installation rejection: " + key);
  return {
    suite: pin.suite,
    status: "passed",
    knownOutcomes: 0,
    boundaries: [],
    admission: {
      sampleId: row.sampleId,
      observedAt: row.observedAt,
      target: key,
      outcome: pin.admission,
    },
    ...(pin.notRun ? { notRun: pin.notRun.map(({ caseId }) => caseId) } : {}),
    validationScope: "installation-only",
  };
}

export async function checkAdmission(pin, version, dir, signal) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsc-admission-"));
  let row;
  try {
    const env = isolatedEnvironment(root);
    const run = async (args, expectRejection = false) => {
      const result = await command("dsh", args, {
        env,
        signal,
        timeoutMs: 90000,
      });
      if (result.error || (!expectRejection && result.code !== 0))
        throw Error(
          "Admission host command failed: " + (result.error || result.code),
        );
      return result;
    };
    const host = (await run(["--version"])).output.trim().split("\n").at(-1);
    if (host !== version) throw Error("Admission host version mismatch");
    await run([
      "--profile",
      "business",
      "--from-default-profile",
      "web",
      "--dump-config",
    ]);
    const profile = path.join(env.DSH_HOME, "profiles/business");
    const pkg = path.join(profile, "node_modules", pin.package);
    const snapshot = () =>
      digest(fs.readFileSync(path.join(profile, "package.json")));
    const before = snapshot(),
      target = pin.package + "@" + pin.version;
    if (present(pkg))
      throw Error("Admission fixture already contains " + target);
    const { output, code } = await run(
      ["plugin", "--profile", "business", "add", target],
      true,
    );
    const start = output.indexOf(rejected(target, host)),
      end = output.indexOf(unchanged, start);
    row = {
      kind: "plugin-compat-check/default-admission",
      schemaVersion: 1,
      suite: pin.suite,
      dshVersion: host,
      target,
      sampleId: randomUUID(),
      observedAt: new Date().toISOString(),
      exitCode: code,
      before,
      after: snapshot(),
      moduleAbsent: !present(pkg),
      diagnostic:
        start < 0 || end < start
          ? ""
          : output
              .slice(start, end + unchanged.length)
              .replaceAll(root, "<private>"),
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  row.privateRootRemoved = !present(root);
  fs.writeFileSync(
    path.join(dir, "admission.json"),
    JSON.stringify(row, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
