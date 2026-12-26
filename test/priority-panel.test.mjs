import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { run } from "../bin/compat-check.mjs";
import { toJSON } from "../lib/report.mjs";
import { nextSteps } from "../lib/finding-guidance.mjs";
import { REPO } from "./helpers.mjs";
import { panelHarness } from "./support/panel-harness.mjs";

function fixture() {
  const report = toJSON(
    run({
      nm: path.join(REPO, "test/fixtures/labels"),
      dshVersion: "0.2.1-rc.2",
      baseline: false,
      _ignoreAutoProbe: true,
    }),
  );
  return {
    schemaVersion: 1,
    kind: "plugin-compat-check/report",
    ok: true,
    error: null,
    exitCode: report.exitCode,
    toolVersion: report.toolVersion,
    baseline: null,
    report,
    computedAt: "2026-10-21T00:00:00.000Z",
    nodeModules: "/private/example/profile/node_modules",
    cache: { hit: true, ageMs: 500, refreshing: false },
  };
}

test("priority list clears incompatible filters, locates the first affected plugin and shows one reason and suggestion per plugin", async (t) => {
  const data = fixture();
  const plugin = data.report.plugins["@label/broken-client"];
  const fatal = plugin.findings[0];
  plugin.findings.unshift(
    structuredClone(data.report.plugins["@label/broken-service"].findings[0]),
  );
  const before = JSON.stringify(data);
  const h = await panelHarness(data);
  t.after(() => h.dispose());
  assert.match(h.text(), /待处理 2 个插件/);
  assert.match(h.text(), /本机检查 · 4 个插件覆盖不足或有未验证项/);
  assert.doesNotMatch(h.text(), /优先核对/);
  const first = h.find(
    (n) => n.props["data-compat-plugin"] === "@label/broken-client",
  );
  assert.match(h.text(first), /确定|疑似/);
  assert.ok(!h.text().includes(data.nodeModules));
  h.field("展开检查路径").props.onClick();
  h.render();
  assert.ok(h.text().includes(data.nodeModules));
  h.field("搜索插件").props.onChange({ target: { value: "healthy" } });
  h.render();
  assert.deepEqual(h.rows(), ["@label/healthy"]);
  h.button("查看原因与建议").props.onClick();
  h.render();
  assert.deepEqual(h.rows(), ["@label/broken-client", "@label/broken-service"]);
  const row = h.find(
    (n) => n.props["data-compat-plugin"] === "@label/broken-client",
  );
  assert.equal(row.props.tabIndex, -1);
  assert.ok(h.text(row).includes(nextSteps(fatal)[0]));
  assert.equal(
    h.nodes().filter((n) => n.props.className === "compat-priority-reason")
      .length,
    2,
  );
  h.button("清除筛选").props.onClick();
  h.render();
  assert.equal(h.rows().length, 4);
  assert.equal(JSON.stringify(data), before);
});

test("a vacuous local report without incompatibilities still explains missing business coverage", async (t) => {
  const data = fixture();
  const report = data.report;
  report.plugins = { "@label/healthy": report.plugins["@label/healthy"] };
  delete report.dependencyGraph;
  report.summary = {
    limited: 1,
    vacuousOk: 1,
    ok: 1,
    broken: 0,
    partial: 0,
    unknown: 0,
  };
  data.exitCode = report.exitCode = 0;
  const h = await panelHarness(data);
  t.after(() => h.dispose());
  assert.match(h.text(), /待处理 0 个插件/);
  assert.match(h.text(), /未发现冲突不等于业务通过/);
  assert.equal(h.button("查看原因与建议"), undefined);
});
