/** Isolated 0.4.0 rc.1–2 probe. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import {
  createOwnedLiveHost,
  poll,
  redactLiveUrl,
} from "./owned-live-host.mjs";
import { stageOwnedCandidate, verifiedArchive } from "./owned-candidate.mjs";
import { readHostRuntime } from "./acceptance-target.mjs";

const hostVersion = process.env.DSC_ACCEPTANCE_DSH_VERSION ?? "0.4.0-rc.1";
assert(["0.4.0-rc.1", "0.4.0-rc.2"].includes(hostVersion));
export async function exerciseProbe401(fixture, validate) {
  assert(process.env.DSC_RC2_ARTIFACT, "explicit candidate tgz required");
  assert.match(process.env.DSC_RC2_ARTIFACT_SHA256 ?? "", /^[a-f0-9]{64}$/);
  const owned = createOwnedLiveHost();
  const name = "owned-probe-401";
  const result = { hostVersion };
  try {
    assert.equal(
      (await owned.exec("dsh", ["--version"])).trim().split("\n").at(-1),
      hostVersion,
    );
    const driver = owned.bootDriver();
    result.node = await readHostRuntime(hostVersion, driver, owned.exec);
    result.carrier = driver.env.ELECTRON_RUN_AS_NODE ? "desktop" : "npm";
    const candidate = await stageOwnedCandidate(owned);
    result.artifactSha256 = candidate.sha256;
    const cwd = await owned.init(name);
    await owned.exec("dsh", [
      "plugin",
      "--profile",
      name,
      "add",
      "file:" + candidate.file,
    ]);
    const output = path.join(owned.root, "receipt.json");
    const patch = path.join(cwd, "cordis.patch.yml");
    fs.appendFileSync(
      patch,
      "\n" +
        stringify([
          { id: "desktop-product-telemetry", disabled: true },
          { id: "product-analytics", disabled: true },
          {
            insert: [
              {
                id: "probe-401",
                name: fileURLToPath(fixture),
                config: { hostModule: driver.module, hostVersion, cwd, output },
              },
            ],
          },
        ]),
    );
    const child = owned.launch(name);
    let log = "",
      failure;
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (b) => {
        log = (log + b).slice(-2500);
      });
    child.on("error", (e) => {
      failure = e;
    });
    try {
      await poll(
        () => {
          if (failure) throw failure;
          if (fs.existsSync(output)) return true;
          assert(child.exitCode === null && !child.signalCode, "probe stopped");
          return false;
        },
        "rc.1 probe timeout",
        120000,
      );
      const row = JSON.parse(fs.readFileSync(output, "utf8"));
      assert(!row.error, row.error);
      result.receipt = validate(row);
      verifiedArchive(candidate.file, candidate.sha256);
    } catch (error) {
      throw Error(error.message + "\n" + redactLiveUrl(log));
    } finally {
      await owned.stop({ child });
    }
  } finally {
    await owned.cleanup();
  }
  assert(!fs.existsSync(owned.root));
  return { ...result, cleaned: true, ok: true };
}
