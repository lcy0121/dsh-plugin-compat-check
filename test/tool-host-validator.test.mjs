import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { transformSync } from "esbuild";
import { toolResult, toolSchemas } from "../plugin/lib/host-tool-contract.js";
for (const [version, archive, digest, prefix] of [
  [
    "rc5",
    process.env.DSC_HOST_SOURCE_ARCHIVE ||
      "tmp/rc5-review-20261030/rc5-source.tgz",
    "a2b94ff1183a87bb1f1d898c6274ae5f8b78accc38931594afd97b58cf0db81f",
    "deepseek-harness-dsh-v0.2.1-rc.5/",
  ],
  [
    "rc22",
    process.env.DSC_RC22_SOURCE_ARCHIVE ||
      "tmp/024-development-20261106/rc1-source-complete.tgz",
    "416750920b64272899259c26b2fa0a4341132c9c19b43337da502ab7ebd599f1",
    "deepseek-harness-dsh-v0.2.2-rc.1/",
  ],
  [
    "rc22-2",
    process.env.DSC_RC22_2_SOURCE_ARCHIVE ||
      "tmp/025-development-20261115/catalogue/rc2-source-proxy.tgz",
    "d376fe64ec4b7c9b5837fb1155ed3a48e7e0e5f5b0aae0b91d9fb836daa8c20e",
    "deepseek-harness-dsh-v0.2.2-rc.2/",
  ],
  [
    "rc22-3",
    process.env.DSC_RC22_3_SOURCE_ARCHIVE ||
      "tmp/025-development-20261115/catalogue/rc3-source-proxy.tgz",
    "bf6d668e52a26edf98aa2ef7960e240c8d9afcefbad2b09887a2cb1e14001dd5",
    "deepseek-harness-dsh-v0.2.2-rc.3/",
  ],
  [
    "rc22-5",
    process.env.DSC_RC22_5_SOURCE_ARCHIVE ||
      "tmp/026-planning-20261120/rc5.tgz",
    "4e24e132a9fc267d5cdc5724525873db2575680e073fd2db4519b92553614215",
    "deepseek-harness-dsh-v0.2.2-rc.5/",
  ],
  [
    "rc30-2",
    process.env.DSC_RC30_2_SOURCE_ARCHIVE ||
      "tmp/028-development/inputs/0.3.0-rc.2.tgz",
    "651d5a8039813e4dbf66680adb25efb582ed885bb96d210e3be4940d46fe1220",
    "deepseek-harness-dsh-v0.3.0-rc.2/",
  ],
  [
    "rc30-3",
    process.env.DSC_RC30_3_SOURCE_ARCHIVE || "tmp/029-dev/rc3.tgz",
    "8bc68f3fb6059985bbac6e7d8f0d33399915fbf1f4b84a1ec36b0b81b966c668",
    "deepseek-harness-dsh-v0.3.0-rc.3/",
  ],
  [
    "rc30-4",
    process.env.DSC_RC30_4_SOURCE_ARCHIVE || "tmp/029-dev/rc4.tgz",
    "b572e809f36f597a37d9a4fb6071e75f808b499607458b6e5708f4e910fdb35e",
    "deepseek-harness-dsh-v0.3.0-rc.4/",
  ],
  [
    "rc30-5",
    process.env.DSC_RC30_5_SOURCE_ARCHIVE || "tmp/029-dev/rc5.tgz",
    "e06766beb53aaeaaf2a699cc100d2f3c30036c0c3cb04d0aad1e3647e4bbb5e5",
    "deepseek-harness-dsh-v0.3.0-rc.5/",
  ],
]) {
  test(
    `official ${version} registration and output validator accepts ordinary, cached, failure and upgrade results`,
    { skip: !fs.existsSync(archive) },
    () => {
      assert.equal(
        createHash("sha256").update(fs.readFileSync(archive)).digest("hex"),
        digest,
      );
      const read = (p) =>
        execFileSync("tar", ["-xOf", archive, prefix + p], {
          encoding: "utf8",
        });
      const values = read("packages/util/values/src/index.ts").replace(
        /^export .*from .*$/gm,
        "",
      );
      const schema = read("packages/core/tools/src/json-schema.ts").replace(
        /^import .*$/gm,
        "",
      );
      const valueModule = { exports: {} };
      vm.runInNewContext(
        transformSync(values, { loader: "ts", format: "cjs" }).code,
        { module: valueModule, exports: valueModule.exports },
      );
      const module = { exports: {} };
      vm.runInNewContext(
        transformSync(schema, { loader: "ts", format: "cjs" }).code,
        {
          module,
          exports: module.exports,
          HarnessError: class extends Error {},
          assertNever: valueModule.exports.assertNever,
          isJsonValue: valueModule.exports.isJsonValue,
        },
      );
      const { assertSupportedJsonSchema, validateJsonSchemaValue } =
        module.exports;
      const outputSchema = toolSchemas().output.schema;
      assertSupportedJsonSchema(outputSchema);
      for (const compat of [
        { ok: true, exitCode: 0 },
        {
          ok: true,
          exitCode: 0,
          cache: { hit: true },
          report: { summary: { limited: 1 }, plugins: {} },
        },
        { ok: false, exitCode: 3, error: "original failure" },
      ]) {
        const result = toolResult(compat, "coverage evidence");
        assert.deepEqual(
          Array.from(validateJsonSchemaValue(outputSchema, result)),
          [],
        );
      }
      const upgrade = {
        ...toolResult({ ok: true, exitCode: 0 }, "static only"),
        upgradePreview: { ok: true, coverage: { runtime: false } },
      };
      assert.deepEqual(
        Array.from(validateJsonSchemaValue(outputSchema, upgrade)),
        [],
      );
      assert(
        validateJsonSchemaValue(outputSchema, { ...upgrade, error: undefined })
          .length > 0,
      );
    },
  );
}
