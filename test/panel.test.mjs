import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { run } from "../bin/compat-check.mjs";
import { toJSON } from "../lib/report.mjs";
import { renderIssueReport } from "../bin/issue-report.mjs";
import { REPO } from "./helpers.mjs";
import { panelHarness } from "./support/panel-harness.mjs";
function sample(dshVersion = "0.2.1-rc.2") {
  const report = toJSON(
    run({
      nm: path.join(REPO, "test/fixtures/labels"),
      dshVersion,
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
    issueReport: renderIssueReport(report),
  };
}
function change(h, label, value) {
  const f = h.field(label);
  assert(f, "Missing control: " + label);
  f.props.onChange({ target: { value } });
  h.render();
}
test("an expired report session explains how to sign in and allows an explicit retry", async () => {
  const data = sample();
  let calls = 0;
  const h = await panelHarness(data, {
    fetcher: async () =>
      ++calls === 1
        ? new Response("unauthorized", { status: 401 })
        : Response.json(data),
  });
  try {
    assert.match(h.text(), /HTTP 401.*登录/);
    assert.doesNotMatch(h.text(), /unauthorized|Unexpected/);
    assert.equal(calls, 1);
    h.button("重试").props.onClick();
    await h.settle();
    assert.equal(calls, 2);
    assert.match(h.text(), /报告已恢复/);
    assert.equal(h.rows().length, 4);
    assert.doesNotMatch(h.text(), /HTTP 401/);
  } finally {
    h.dispose();
  }
});
test("panel search and combined verdict/certainty/verification filters change visible rows without altering report", async () => {
  const data = sample(),
    before = JSON.stringify(data);
  const h = await panelHarness(data);
  change(h, "搜索插件", "broken");
  const count = h.find(
    (n) => n.props.role === "status" && h.text(n).includes("显示 2 / 4 个插件"),
  );
  assert.equal(count.props["aria-atomic"], true);
  assert.equal(count.props.tabIndex, 0);
  assert.equal(count.props["aria-live"], "polite");
  assert.deepEqual(h.rows(), ["@label/broken-client", "@label/broken-service"]);
  change(h, "按结论筛选", "broken");
  assert.deepEqual(h.rows(), ["@label/broken-client"]);
  change(h, "按确定性筛选", "suspected");
  assert.deepEqual(h.rows(), []);
  assert.match(h.text(), /没有符合筛选条件/);
  change(h, "按确定性筛选", "certain");
  change(h, "按验证状态筛选", "pending");
  assert.deepEqual(h.rows(), ["@label/broken-client"]);
  assert.equal(JSON.stringify(data), before);
});
test("panel preview copies the same full sanitized report only on explicit copy, including hidden rows", async () => {
  const data = sample(),
    copied = [];
  const h = await panelHarness(data, {
    clipboard: { writeText: async (v) => copied.push(v) },
  });
  change(h, "搜索插件", "healthy");
  const b = h.button("预览故障报告");
  assert(b, "Preview entry missing");
  b.props.onClick();
  h.render();
  assert.equal(copied.length, 0);
  const preview = h.field("故障报告预览");
  assert(preview);
  assert.equal(preview.props.value, data.issueReport);
  assert.match(preview.props.value, /broken/);
  assert.doesNotMatch(preview.props.value, /\/private\/example/);
  const copy = h.button("复制报告");
  assert(copy);
  await copy.props.onClick();
  await h.settle();
  assert.deepEqual(copied, [data.issueReport]);
  assert.match(h.text(), /已复制/);
});
test("clipboard denial preserves a selectable preview and gives manual copy guidance", async () => {
  const h = await panelHarness(sample(), {
    clipboard: {
      writeText: async () => {
        throw Error("denied");
      },
    },
  });
  const b = h.button("预览故障报告");
  assert(b);
  b.props.onClick();
  h.render();
  await h.button("复制报告").props.onClick();
  await h.settle();
  assert(h.field("故障报告预览"));
  assert.match(h.text(), /手动复制/);
});
test("new-risk view cannot turn absent or incomparable baseline into a clean conclusion", async () => {
  const h = await panelHarness(sample());
  const b = h.button("本次新增风险");
  assert(b, "New-risk view missing");
  b.props.onClick();
  h.render();
  assert.match(h.text(), /没有可比较的基线|尚无可比较基线/);
  assert.match(h.text(), /不表示没有风险/);
});
test("panel keeps report time, cache age and pending coverage visible with collapsible details", async () => {
  const h = await panelHarness(sample());
  assert.match(h.text(), /2026-10-21/);
  assert.match(h.text(), /缓存/);
  assert(
    h.find((n) => n.type === "button" && n.props["aria-expanded"] === false),
    "Details must be collapsible",
  );
  assert.match(h.text(), /证据覆盖/);
});

test("comparable new-risk view uses the existing baseline diff, including worsening, and excludes newly added healthy plugins", async () => {
  const { snapshotForBaseline, diffAgainstBaseline, badgeFor } = await import(
    "../lib/baseline.mjs"
  );
  const data = sample(),
    next = snapshotForBaseline(
      { plugins: data.report.plugins, observation: data.report.observation },
      data.report.dshVersion,
    );
  const previous = structuredClone(next);
  previous.plugins["@label/broken-client"].findings = [];
  previous.plugins["@label/broken-client"].verdict = "ok";
  previous.plugins["@label/broken-client"].vacuous = true;
  delete previous.plugins["@label/healthy"];
  const diff = diffAgainstBaseline(previous, next);
  assert.equal(diff.comparable, true);
  assert.equal(diff.worsened[0].name, "@label/broken-client");
  data.baseline = { wrote: false, badge: badgeFor(diff), diff };
  data.report.baseline = data.baseline;
  const h = await panelHarness(data);
  h.button("本次新增风险").props.onClick();
  h.render();
  assert.deepEqual(h.rows(), ["@label/broken-client"]);
  assert.match(h.text(), /无变化不表示业务通过/);
});
test("readable finding guidance is available in both collapsed-row details and the plugin detail section", async () => {
  for (const subject of [undefined, "@label/broken-client"]) {
    const h = await panelHarness(sample(), { subject });
    if (!subject) {
      h.find(
        (n) =>
          n.type === "button" &&
          n.props["aria-label"] === "展开查看 1 条发现与未验证项",
      ).props.onClick();
      h.render();
    }
    assert.match(h.text(), /下一步核实/);
  }
});

test("primary plugin results precede all auxiliary workflows and remain visible by default", async () => {
  const h = await panelHarness(sample());
  try {
    const nodes = h.nodes();
    const results = nodes.findIndex(
      (n) => n.type === "table" && n.props["aria-label"] === "插件兼容性结果",
    );
    assert(results >= 0, "The primary table needs an accessible identity");
    for (const label of ["依赖关系与潜在影响"])
      assert(
        results < nodes.findIndex((n) => n.props["aria-label"] === label),
        label,
      );
    assert(results < nodes.findIndex((n) => n.props["data-upgrade-preview"]));
    assert(
      results <
        nodes.findIndex(
          (n) => n.type === "button" && h.text(n) === "预览故障报告",
        ),
    );
    assert.equal(h.rows().length, 4);
  } finally {
    h.dispose();
  }
});

test("auxiliary loader table starts unmounted and its explicit toggle preserves report and main filters", async () => {
  const data = sample(),
    before = JSON.stringify(data);
  const h = await panelHarness(data);
  try {
    const findToggle = () =>
      h.find(
        (n) =>
          n.type === "button" &&
          n.props["aria-label"] === "展开插件及 loader 条目",
      );
    const toggle = findToggle();
    assert(toggle, "Large auxiliary tables need an explicit expansion control");
    assert.equal(toggle.props["aria-expanded"], false);
    assert(
      !h.find(
        (n) =>
          n.type === "table" && n.props["aria-label"] === "插件及 loader 条目",
      ),
    );
    change(h, "搜索插件", "healthy");
    toggle.props.onClick();
    h.render();
    const table = h.find(
      (n) =>
        n.type === "table" && n.props["aria-label"] === "插件及 loader 条目",
    );
    assert(table);
    const cells = h.nodes(table).filter((n) => n.type === "td");
    assert(cells.length > 0);
    const close = h.find(
      (n) =>
        n.type === "button" &&
        n.props["aria-label"] === "收起插件及 loader 条目",
    );
    assert.equal(close.props["aria-expanded"], true);
    close.props.onClick();
    h.render();
    assert(
      !h.find(
        (n) =>
          n.type === "table" && n.props["aria-label"] === "插件及 loader 条目",
      ),
    );
    assert.deepEqual(h.rows(), ["@label/healthy"]);
    assert.equal(JSON.stringify(data), before);
  } finally {
    h.dispose();
  }
});

test("overview and plugin detail use the same shadcn controls and semantic status badges", async () => {
  for (const subject of [undefined, "@label/broken-client"]) {
    const h = await panelHarness(sample(), { subject });
    try {
      assert(
        h.find((n) => n.type === "button" && n.props["data-slot"] === "button"),
      );
      assert(h.find((n) => n.props["data-slot"] === "badge"));
      if (!subject) {
        assert.equal(h.field("搜索插件").props["data-slot"], "input");
        assert.equal(h.field("按结论筛选").props["data-slot"], "native-select");
      }
    } finally {
      h.dispose();
    }
  }
});

test("report context stays with results while upgrade and report explanations have distinct cards", async () => {
  const data = sample();
  data.nodeModulesWhy = "isolated preview profile";
  const h = await panelHarness(data);
  try {
    const card = (label) =>
      h.find(
        (n) =>
          n.type === "section" &&
          ["card", "collapsible"].includes(n.props["data-slot"]) &&
          n.props["aria-label"] === label,
      );
    const primary = card("兼容性体检结果");
    const upgrade = card("升级前兼容性预检");
    const explanation = card("报告说明与检查信息");
    assert(
      upgrade,
      "Upgrade preview must have the same card boundary as other tools",
    );
    assert(h.nodes(upgrade).some((n) => n.props["data-upgrade-preview"]));
    assert(
      explanation,
      "Report-wide legend and diagnostics need an explicit group",
    );
    h.field("展开报告与证据说明").props.onClick();
    h.field("展开报告说明与检查信息").props.onClick();
    h.render();
    assert.match(h.text(card("兼容性体检结果")), /确定（certain）.*影响依据/s);
    assert.match(h.text(card("报告说明与检查信息")), /工具版本：/);
    h.field("展开查看采样与检查信息").props.onClick();
    h.render();
    assert.match(
      h.text(card("报告说明与检查信息")),
      /isolated preview profile/,
    );
    assert.doesNotMatch(h.text(primary), /工具版本：|对象来源：/);
    assert.match(h.text(primary), /2026-10-21|缓存/);
    const nodes = h.nodes(card("兼容性体检结果"));
    const separators = nodes
      .map((n, i) => (n.props["data-slot"] === "separator" ? i : -1))
      .filter((i) => i >= 0);
    const search = nodes.indexOf(h.field("搜索插件"));
    const table = nodes.findIndex((n) => n.type === "table");
    assert.equal(separators.length, 2);
    assert(
      separators[0] < search && search < separators[1] && separators[1] < table,
    );
  } finally {
    h.dispose();
  }
});

test("all report disclosures use explicit shared expand/collapse buttons and preserve form input", async () => {
  const h = await panelHarness(sample());
  try {
    h.field("展开报告说明与检查信息").props.onClick();
    h.render();
    assert(
      !h.find((n) => n.type === "details" || n.type === "summary"),
      "Native triangle-only disclosures must be replaced across the panel",
    );
    for (const title of [
      "升级前兼容性预检（静态）",
      "查看采样与检查信息",
      "查看已认证目录与来源",
    ]) {
      const expand = h.field("展开" + title);
      assert(expand, title);
      assert.equal(expand.props["data-slot"], "button");
      assert.equal(expand.props["aria-expanded"], false);
      expand.props.onClick();
      h.render();
      assert.equal(h.field("收起" + title).props["aria-expanded"], true);
      if (title.startsWith("升级")) {
        const content = () =>
          h
            .nodes(h.find((n) => n.props["data-upgrade-preview"]))
            .find((n) => n.props["data-slot"] === "collapsible-content");
        assert.equal(content().props.hidden, false);
        change(h, "目标 DSH 版本", "0.2.1-rc.3");
        h.field("收起" + title).props.onClick();
        h.render();
        assert.equal(content().props.hidden, true);
        h.field("展开" + title).props.onClick();
        h.render();
        assert.equal(h.field("目标 DSH 版本").props.value, "0.2.1-rc.3");
      }
      h.field("收起" + title).props.onClick();
      h.render();
      assert.equal(h.field("展开" + title).props["aria-expanded"], false);
    }
  } finally {
    h.dispose();
  }
});

test("shipped rc.2 details and badges resolve live item owners and drop stale or ambiguous matches", async () => {
  const id = "@label/broken-client";
  const entry = { options: { id }, module: "@label/healthy", registrant: id };
  let entries = [entry];
  const h = await panelHarness(sample("0.3.0-rc.2"), {
    slotEntries(name) {
      assert.equal(name, "plugins.item");
      return entries;
    },
    views: ["plugins.detail.section", "plugins.detail.badge"].map((slot) => ({
      slot,
      props: { subject: { kind: "item", id } },
    })),
  });
  const owners = () =>
    ["data-compat-detail", "data-compat-detail-badge"].map(
      (key) => h.find((n) => n.props[key])?.props[key],
    );
  try {
    assert.deepEqual(owners(), ["@label/healthy", "@label/healthy"]);
    for (entries of [
      [],
      [{ options: { id }, registrant: id }],
      [entry, { options: { id } }],
      [entry, { ...entry, module: id }],
    ]) {
      h.render();
      assert.deepEqual(owners(), [undefined, undefined]);
    }
    entries = [entry];
    h.render();
    assert.deepEqual(owners(), ["@label/healthy", "@label/healthy"]);
  } finally {
    h.dispose();
  }
});

test("mounted overview, detail and badge reuse one transport subscription", async () => {
  const data = sample(),
    requests = [],
    timers = [];
  const h = await panelHarness(data, {
    views: [
      { slot: "settings.plugins.tab" },
      {
        slot: "plugins.detail.section",
        props: {
          subject: { kind: "package", pkg: { name: "@label/healthy" } },
        },
      },
      {
        slot: "plugins.detail.badge",
        props: {
          subject: { kind: "package", pkg: { name: "@label/healthy" } },
        },
      },
    ],
    fetcher: async (url) => {
      requests.push(url);
      return { ok: true, json: async () => data };
    },
    timers: {
      setTimeout: (fn, ms) => {
        if (ms === 50000) return fn;
        assert.equal(ms, 2000);
        timers.push(fn);
        return fn;
      },
      clearTimeout: () => {},
    },
  });
  try {
    assert.equal(requests.length, 1);
    assert.equal(timers.length, 1);
    assert(h.find((n) => n.props["data-compat-detail"] === "@label/healthy"));
    assert(
      h.find((n) => n.props["data-compat-detail-badge"] === "@label/healthy"),
    );
  } finally {
    h.dispose();
  }
});

test("closed read-only findings build no evidence DOM and upgrade forms mount only on first opening", async () => {
  const h = await panelHarness(sample());
  try {
    assert.equal(h.field("目标 DSH 版本"), undefined);
    assert.doesNotMatch(h.text(), /下一步核实/);
    const details = h.find(
      (n) =>
        n.type === "button" &&
        n.props["aria-label"] === "展开查看 1 条发现与未验证项",
    );
    details.props.onClick();
    h.render();
    assert.match(h.text(), /下一步核实/);
    h.find(
      (n) =>
        n.type === "button" &&
        n.props["aria-label"] === "收起查看 1 条发现与未验证项",
    ).props.onClick();
    h.render();
    assert.doesNotMatch(h.text(), /下一步核实/);
    h.field("展开升级前兼容性预检（静态）").props.onClick();
    h.render();
    change(h, "目标 DSH 版本", "0.2.1-rc.3");
    h.field("收起升级前兼容性预检（静态）").props.onClick();
    h.render();
    assert.equal(h.field("目标 DSH 版本").props.value, "0.2.1-rc.3");
  } finally {
    h.dispose();
  }
});

test("large report pages bound DOM while filters and full export retain the entire report", async () => {
  const data = sample();
  const seed = structuredClone(
    data.report.plugins["@label/healthy"] ||
      Object.values(data.report.plugins).find((p) => p.verdict === "ok"),
  );
  data.report.plugins = Object.fromEntries(
    Array.from({ length: 123 }, (_, i) => [
      `@large/plugin-${String(i).padStart(3, "0")}`,
      {
        ...structuredClone(seed),
        name: `@large/plugin-${String(i).padStart(3, "0")}`,
      },
    ]),
  );
  data.report.summary = {
    ...data.report.summary,
    total: 123,
    limited: seed.coverage.status === "limited" ? 123 : 0,
    ok: 123,
    broken: 0,
    partial: 0,
    unknown: 0,
    vacuousOk: seed.vacuous ? 123 : 0,
  };
  data.exitCode = data.report.exitCode = 0;
  delete data.report.dependencyGraph;
  data.issueReport = "all 123 plugins, including plugin-122";
  const before = JSON.stringify(data);
  const h = await panelHarness(data);
  try {
    assert.equal(h.rows().length, 50);
    assert.equal(h.rows()[0], "@large/plugin-000");
    h.field("下一页插件兼容性结果").props.onClick();
    h.render();
    assert.equal(h.rows().length, 50);
    assert.equal(h.rows()[0], "@large/plugin-050");
    h.field("下一页插件兼容性结果").props.onClick();
    h.render();
    assert.equal(h.rows().length, 23);
    assert(h.field("下一页插件兼容性结果").props.disabled);
    change(h, "搜索插件", "plugin-122");
    assert.deepEqual(h.rows(), ["@large/plugin-122"]);
    change(h, "搜索插件", "");
    assert.equal(h.rows()[0], "@large/plugin-000");
    h.button("预览故障报告").props.onClick();
    h.render();
    assert.equal(h.field("故障报告预览").props.value, data.issueReport);
    assert.equal(JSON.stringify(data), before);
  } finally {
    h.dispose();
  }
});

test("a single plugin finding list is paged without truncating its exported report", async () => {
  const data = sample(),
    pl = data.report.plugins["@label/broken-client"],
    seed = pl.findings[0];
  pl.findings = Array.from({ length: 123 }, (_, i) => ({
    ...structuredClone(seed),
    basis: `finding-marker-${i}`,
    location: { file: "lib/index.js", line: i + 1 },
  }));
  data.issueReport = renderIssueReport(data.report);
  const before = JSON.stringify(data);
  const h = await panelHarness(data);
  try {
    h.field("展开查看 123 条发现与未验证项").props.onClick();
    h.render();
    assert.match(h.text(), /finding-marker-0\b/);
    assert.doesNotMatch(h.text(), /finding-marker-50\b/);
    h.field("下一页插件发现").props.onClick();
    h.render();
    assert.match(h.text(), /finding-marker-50\b/);
    assert.doesNotMatch(h.text(), /finding-marker-0\b/);
    h.field("下一页插件发现").props.onClick();
    h.render();
    assert.match(h.text(), /finding-marker-122\b/);
    h.button("预览故障报告").props.onClick();
    h.render();
    assert(
      h.field("故障报告预览").props.value.includes("finding\\-marker\\-122"),
    );
    assert.equal(JSON.stringify(data), before);
  } finally {
    h.dispose();
  }
});

test("issue preview and explicit clipboard copy use the CLI redacted whole-field output", async () => {
  const data = sample();
  data.report.plugins["@label/broken-client"].findings[0].basis =
    'loader failed {"outer":{"PaSsWoRd":"CANARY_QUOTED_CREDENTIAL"}} suffix';
  data.issueReport = renderIssueReport(data.report);
  const before = JSON.stringify(data);
  let copied;
  const h = await panelHarness(data, {
    clipboard: {
      writeText: async (value) => {
        copied = value;
      },
    },
  });
  try {
    h.button("预览故障报告").props.onClick();
    h.render();
    const preview = h.field("故障报告预览").props.value;
    assert.equal(preview, data.issueReport);
    assert(!preview.includes("CANARY"));
    assert(preview.includes("`@label/broken-client`"));
    await h.button("复制报告").props.onClick();
    assert.equal(copied, preview);
    assert.equal(JSON.stringify(data), before);
  } finally {
    h.dispose();
  }
});
