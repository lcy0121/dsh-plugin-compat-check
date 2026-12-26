import { feedback } from "../../../lib/workflow-ui.mjs";
import {
  catalogueLines,
  evidenceNote,
  profileSource,
} from "../i18n/presentation.mjs";
import { LanguageSelect } from "../i18n/locale.jsx";
import {
  t,
  builtin,
  uiMessage,
  messageText,
  localeStore,
} from "../i18n/runtime.mjs";
import { renderIssueReport } from "../../../lib/issue-report.mjs";
import { nextSteps } from "../../../lib/finding-guidance.mjs";
import { useReportNavigation } from "./navigation.jsx";
import { HistoryTools } from "./history.jsx";
import { responseError } from "../http-errors.mjs";
/** Ordinary report layout, filters, export and auxiliary panels. */
import * as React from "react";
import {
  h,
  useMemo,
  styles,
  mergeStyle,
  VERDICT,
  CATEGORY,
  Coverage,
  EvidenceLegend,
  FindingDisclosure,
} from "../components/report-common.jsx";
import {
  Card,
  Fold,
  Button,
  Separator,
  Alert,
  DeferredPanel,
  Pager,
  Badge as StatusBadge,
} from "../components/ui/index.jsx";
import { catalogLines } from "../../../lib/contracts.mjs";
import { UpgradePreview } from "./upgrade.jsx";
function needsAttention(plugin) {
  return plugin.verdict === "broken" || plugin.verdict === "partial";
}

function PrimaryFinding({ plugin, priority }) {
  const finding =
    plugin.findings.find((f) => f.severity === "fatal") ??
    plugin.findings.find((f) => f.severity === "feature-dead") ??
    plugin.findings[0];
  if (!finding) return null;
  return h(
    "div",
    { className: "compat-priority-reason" },
    h(
      "strong",
      null,
      priority ? t("优先核对") + " · " : null,
      builtin(CATEGORY[finding.category]) || finding.category,
      finding.certainty === "certain" ? t(" [确定]") : t(" [疑似]"),
    ),
    finding.service
      ? h(
          "code",
          null,
          " ",
          [finding.service, finding.method].filter(Boolean).join("."),
        )
      : null,
    priority ? h("div", null, builtin(nextSteps(finding)[0])) : null,
  );
}

export function createReportPanels({
  ReviewContract,
  DependencyPanel,
  FindingReviewPanel,
  FunctionalHealthPanel,
  Badge,
}) {
  const ReportContract = { catalogLines: catalogueLines };
  function ReportPreview(p) {
    var shown = React.useState(false),
      copied = React.useState("");
    const text = useMemo(() => {
      const original =
        typeof p.data.issueReport === "string" ? p.data.issueReport : null;
      if (!shown[0] || original === null) return null;
      if (
        localeStore.locale() === "zh" ||
        !original.startsWith("# DSH 插件兼容性故障报告\n")
      )
        return original;
      return renderIssueReport(p.data.report, {
        translate: t,
        explain: evidenceNote,
        findingText: builtin,
      });
    }, [shown[0], p.data.issueReport, p.data.report]);
    return h(
      "div",
      { className: "compat-report-export" },
      h(
        "button",
        {
          type: "button",
          style: styles.btn,
          onClick: function () {
            shown[1](!shown[0]);
            copied[1]("");
          },
        },
        shown[0] ? t("关闭报告预览") : t("预览故障报告"),
      ),
      shown[0]
        ? h(
            "div",
            { style: { margin: "10px 0" } },
            h(
              "p",
              { style: styles.paragraph },
              t(
                "这是本次完整报告，筛选不会删减导出内容。保留插件名与包内位置；请预览敏感信息后再分享。",
              ),
            ),
            text === null
              ? h(
                  "div",
                  { role: "status" },
                  t(
                    "当前报告未提供导出文本，请刷新并确认宿主与客户端版本一致。",
                  ),
                )
              : h(
                  "div",
                  null,
                  h("textarea", {
                    "aria-label": t("故障报告预览"),
                    readOnly: true,
                    value: text,
                    rows: 14,
                    style: mergeStyle(styles.mono, {
                      width: "100%",
                      boxSizing: "border-box",
                      color: "inherit",
                      background: "transparent",
                    }),
                    onFocus: function (event) {
                      event.target.select();
                    },
                  }),
                  h(
                    "button",
                    {
                      type: "button",
                      style: styles.btn,
                      onClick: async function () {
                        try {
                          if (
                            typeof navigator === "undefined" ||
                            !navigator.clipboard ||
                            !navigator.clipboard.writeText
                          )
                            throw Error("Clipboard unavailable");
                          await navigator.clipboard.writeText(text);
                          copied[1](
                            uiMessage("已复制。请确认敏感信息后再分享。"),
                          );
                        } catch (error) {
                          copied[1](
                            uiMessage("无法自动复制，请选中预览文本手动复制。"),
                          );
                        }
                      },
                    },
                    t("复制报告"),
                  ),
                  h(
                    "span",
                    { role: "status", style: styles.annotation },
                    messageText(copied[0]),
                  ),
                ),
          )
        : null,
    );
  }

  function ReportTime(p) {
    var d = p.data,
      c = d.cache;
    var cache =
      c && c.hit
        ? t("缓存报告（约 {p0} 秒前）", {
            p0: Math.max(0, Math.round(c.ageMs / 1000)),
          })
        : t("本次重新计算的报告");
    if (c && c.stale) cache += t("；输入已变化，报告待刷新");
    if (c && c.refreshing) cache += t("；后台正在刷新");
    return h(
      "div",
      { className: "compat-meta compat-report-meta" },
      t("报告时间：{p0} · {p1}", {
        p0: d.computedAt || t("未提供"),
        p1: cache,
      }),
    );
  }
  function ReportMeta({ data: d }) {
    return h(
      "div",
      { className: "compat-meta" },
      h(ReportTime, { data: d }),
      h(
        "div",
        null,
        t("目标 DSH：{p0}", { p0: d.report.dshVersion || t("未知") }),
      ),
      h(Fold, { title: t("检查路径"), framed: false }, () =>
        h("code", { style: styles.mono }, d.nodeModules || t("未提供")),
      ),
      h(
        "div",
        {
          "data-catalog-status": d.report.catalog?.verified
            ? "verified"
            : "uncertified",
        },
        !d.report.catalog?.verified
          ? h(
              Alert,
              { role: "alert" },
              builtin(d.report.catalog?.warning) ||
                t("API目录身份未提供，目标版本未认证。"),
            )
          : null,
        h(
          "details",
          null,
          h(
            "summary",
            null,
            d.report.catalog?.verified
              ? t("查看已认证目录与来源")
              : t("查看目录与覆盖限制"),
          ),
          ...ReportContract.catalogLines(d.report.catalog).map((line, i) =>
            h("div", { key: i }, line),
          ),
        ),
      ),
    );
  }

  async function saveFindingReview(body) {
    var response = await fetch("/plugin-compat-check/reviews", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-DSH-Compat-Request": "1",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw await responseError(response);
    var result = await response.json();
    if (!result.ok || result.reviews?.error)
      throw new Error(
        result.error || result.reviews?.error || t("人工处置保存失败"),
      );
    return result.reviews;
  }

  function Table(p) {
    const view = useReportNavigation();
    var data = p.data;
    var report = data && data.report;
    var queryState = React.useState(""),
      verdictState = React.useState("all"),
      certaintyState = React.useState("all"),
      pendingState = React.useState("all"),
      risksState = React.useState(false);
    const [pagination, setPagination] = React.useState(null);
    const [reviewFocus, setReviewFocus] = React.useState(null);
    const [mainFocus, setMainFocus] = React.useState(null);
    const sequence = React.useRef(0);
    const [jump, setJump] = React.useState(0);
    React.useEffect(() => {
      if (!jump) return;
      const row = view.root.current?.querySelector?.(
        '[data-compat-plugin][tabindex="-1"]',
      );
      row?.focus?.({ preventScroll: true });
      row?.scrollIntoView?.({ block: "start" });
    }, [jump]);
    const reviewIndex = useMemo(() => {
      const byPlugin = new Map(),
        byId = new Map();
      if (
        ReviewContract.validateReviewEnvelope(data?.reviews, report) &&
        !data.reviews.error
      ) {
        for (const item of data.reviews.items) {
          if (!byPlugin.has(item.pluginName))
            byPlugin.set(item.pluginName, new Map());
          byPlugin.get(item.pluginName).set(item.findingIndex, item);
          byId.set(item.findingId, item);
        }
      }
      return { byPlugin, byId, token: data?.reviews?.contextToken };
    }, [report, data?.reviews]);
    const names = useMemo(
      () =>
        Object.keys(report?.plugins || {}).sort((a, b) => {
          const rank = { broken: 0, partial: 1, unknown: 2, ok: 3 };
          return (
            rank[report.plugins[a].verdict] - rank[report.plugins[b].verdict] ||
            a.localeCompare(b)
          );
        }),
      [report],
    );
    const diff = data?.baseline?.diff;
    const comparable = Boolean(diff?.comparable);
    const risks = useMemo(() => {
      const result = new Set();
      if (comparable) {
        for (const entry of diff.worsened || []) result.add(entry.name);
        for (const entry of diff.added || [])
          if (report?.plugins[entry.name]?.findings.length)
            result.add(entry.name);
      }
      return result;
    }, [diff, report, comparable]);
    const filterKey = JSON.stringify([
      queryState[0],
      verdictState[0],
      certaintyState[0],
      pendingState[0],
      risksState[0],
    ]);
    const shown = useMemo(() => {
      const query = String(queryState[0]).trim().toLowerCase();
      return names.filter((name) => {
        const pl = report.plugins[name];
        const pending =
          pl.coverage.status !== "complete" ||
          pl.vacuous ||
          (pl.clientSide || []).length > 0;
        return (
          name.toLowerCase().includes(query) &&
          (verdictState[0] === "all" ||
            (verdictState[0] === "priority"
              ? needsAttention(pl)
              : pl.verdict === verdictState[0])) &&
          (certaintyState[0] === "all" ||
            pl.findings.some((f) => f.certainty === certaintyState[0])) &&
          (pendingState[0] === "all" ||
            (pendingState[0] === "pending" ? pending : !pending)) &&
          (!risksState[0] || (comparable && risks.has(name)))
        );
      });
    }, [names, report, filterKey, risks, comparable]);
    const pageSize = 50;
    const page =
      pagination?.report === report && pagination?.filterKey === filterKey
        ? Math.min(
            pagination.page,
            Math.max(0, Math.ceil(shown.length / pageSize) - 1),
          )
        : 0;
    const visible = shown.slice(page * pageSize, (page + 1) * pageSize);
    if (!report) return null;
    const locateMain = (token, id) => {
      if (token !== reviewIndex.token) return;
      const item = reviewIndex.byId.get(id);
      if (!item) return;
      queryState[1]("");
      verdictState[1]("all");
      certaintyState[1]("all");
      pendingState[1]("all");
      risksState[1](false);
      setPagination({
        report,
        filterKey: JSON.stringify(["", "all", "all", "all", false]),
        page: Math.floor(names.indexOf(item.pluginName) / pageSize),
      });
      setMainFocus({
        contextToken: token,
        findingId: id,
        nonce: ++sequence.current,
      });
    };
    var s = report.summary || {};
    const priorityCount = (s.broken || 0) + (s.partial || 0);
    function showPriority() {
      queryState[1]("");
      verdictState[1]("priority");
      certaintyState[1]("all");
      pendingState[1]("all");
      risksState[1](false);
      setPagination(null);
      setMainFocus(null);
      setJump((i) => i + 1);
    }
    function select(label, state, options) {
      return h(
        "select",
        {
          "aria-label": label,
          value: state[0],
          style: styles.btn,
          onChange: function (event) {
            setPagination(null);
            state[1](event.target.value);
          },
        },
        options.map(function (option) {
          return h("option", { key: option[0], value: option[0] }, option[1]);
        }),
      );
    }
    return h(
      "div",
      { className: "compat-page", ref: view.root },
      view.nav,
      h(
        "div",
        {
          className: "compat-view",
          hidden: view.active !== "report",
          "data-view-panel": "report",
        },
        h(
          Card,
          { className: "compat-primary", "aria-label": t("兼容性体检结果") },
          h(
            "div",
            { className: "compat-heading" },
            h("h2", { className: "compat-title" }, t("兼容性检查")),
            h(LanguageSelect),
            h(
              "span",
              { className: "compat-subtitle" },
              t("{p0} 个已安装插件", { p0: names.length }),
            ),
            h(
              Button,
              {
                variant: "default",
                type: "button",
                disabled: p.refreshing,
                onClick: () => p.onReload(),
                style: { marginLeft: "auto" },
              },
              t("重新检查"),
            ),
          ),
          h(
            "div",
            { className: "compat-metrics", "aria-label": t("兼容性摘要") },
            ...[
              ["broken", t("不兼容")],
              ["partial", t("部分可用")],
              ["unknown", t("未知")],
              ["ok", t("可用")],
            ].map(([key, label]) =>
              h(
                "div",
                { key },
                h("strong", null, s[key] || 0),
                h(StatusBadge, { tone: key }, label),
              ),
            ),
          ),
          h(
            "div",
            { className: "compat-priority" },
            h(
              "strong",
              null,
              t("待处理 {p0} 个插件（不兼容或部分可用）", {
                p0: priorityCount,
              }),
            ),
            priorityCount > 0
              ? h(
                  Button,
                  { type: "button", onClick: showPriority },
                  t("查看原因与建议"),
                )
              : null,
          ),
          h(
            "p",
            { className: "compat-coverage-note" },
            t(
              "本机检查 · {p0} 个插件覆盖不足或有未验证项。可用仅表示未发现兼容性冲突。",
              { p0: s.limited || 0 },
            ),
          ),
          s.vacuousOk
            ? h(
                "p",
                { className: "compat-coverage-note" },
                t("{p0} 个“可用”没有已验证调用；未发现冲突不等于业务通过。", {
                  p0: s.vacuousOk,
                }),
              )
            : null,
          h(
            "div",
            { className: "compat-report-context" },
            feedback(h, {
              busy:
                (p.refreshing || data.cache?.refreshing) &&
                t("正在刷新，仍显示上次成功的报告。"),
              error:
                data.cache?.refreshError &&
                t("最近刷新失败，保留上次成功报告：{p0}", {
                  p0: data.cache.refreshError,
                }),
              notice: p.recovered && t("报告已恢复。"),
            }),
            h(ReportMeta, { data: data }),
            h(Badge, { baseline: data.baseline }),
          ),
          h(Separator, { className: "compat-section-divider" }),
          h(
            "div",
            { className: "compat-toolbar" },
            h("input", {
              "aria-label": t("搜索插件"),
              placeholder: t("搜索插件名称"),
              value: queryState[0],
              style: mergeStyle(styles.btn, { minWidth: "150px" }),
              onChange: function (event) {
                setPagination(null);
                queryState[1](event.target.value);
              },
            }),
            select(t("按结论筛选"), verdictState, [
              ["all", t("全部结论")],
              ["priority", t("待处理插件")],
              ["broken", t("不兼容")],
              ["partial", t("部分可用")],
              ["unknown", t("未知")],
              ["ok", t("可用")],
            ]),
            select(t("按确定性筛选"), certaintyState, [
              ["all", t("全部确定性")],
              ["certain", t("含确定发现")],
              ["suspected", t("含疑似发现")],
            ]),
            select(t("按验证状态筛选"), pendingState, [
              ["all", t("全部验证状态")],
              ["pending", t("有待验证部分")],
              ["complete", t("无待验证部分")],
            ]),
            h(
              "button",
              {
                type: "button",
                style: styles.btn,
                "aria-pressed": risksState[0],
                onClick: function () {
                  setPagination(null);
                  risksState[1](!risksState[0]);
                },
              },
              t("本次新增风险"),
            ),
            h(
              "button",
              {
                type: "button",
                style: styles.btn,
                onClick: function () {
                  setPagination(null);
                  queryState[1]("");
                  verdictState[1]("all");
                  certaintyState[1]("all");
                  pendingState[1]("all");
                  risksState[1](false);
                },
              },
              t("清除筛选"),
            ),
          ),
          risksState[0]
            ? h(
                "div",
                { role: "status", style: styles.paragraph },
                comparable
                  ? t(
                      "仅显示基线差分中的新增或变重风险；无变化不表示业务通过。",
                    )
                  : t(
                      "尚无可比较基线；本视图不能判断新增风险，不表示没有风险。",
                    ),
              )
            : null,
          h(
            "div",
            {
              style: styles.annotation,
              role: "status",
              "aria-live": "polite",
              "aria-atomic": true,
              tabIndex: 0,
            },
            t("显示 {p0} / {p1} 个插件；筛选仅改变呈现。", {
              p0: shown.length,
              p1: names.length,
            }),
          ),
          !shown.length
            ? h(
                "div",
                { style: styles.paragraph },
                t("没有符合筛选条件的插件。清除筛选可查看完整报告。"),
              )
            : null,
          h(Separator, { className: "compat-results-divider" }),
          h(
            "div",
            { style: { overflowX: "auto" } },
            h(
              "table",
              {
                className: "compat-results",
                "aria-label": t("插件兼容性结果"),
              },
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  h("th", { style: styles.th }, t("插件")),
                  h("th", { style: styles.th }, t("结论")),
                  h("th", { style: styles.th }, t("发现与核实")),
                ),
              ),
              h(
                "tbody",
                null,
                visible.map(function (n) {
                  var pl = report.plugins[n],
                    v = VERDICT[pl.verdict] || VERDICT.unknown;
                  return h(
                    "tr",
                    {
                      key: n,
                      "data-compat-plugin": n,
                      ...(verdictState[0] === "priority" && n === visible[0]
                        ? { tabIndex: -1 }
                        : {}),
                    },
                    h(
                      "td",
                      { style: styles.td },
                      h("div", null, n),
                      h(
                        "div",
                        { style: styles.mono },
                        "@" +
                          (pl.version || "?") +
                          (pl.vacuous ? t(" · 无已验证调用") : ""),
                      ),
                    ),
                    h(
                      "td",
                      { style: styles.td },
                      h(StatusBadge, { tone: pl.verdict }, v.text),
                    ),
                    h(
                      "td",
                      { style: styles.td },
                      h(PrimaryFinding, {
                        plugin: pl,
                        priority: verdictState[0] === "priority",
                      }),
                      h(Coverage, { plugin: pl }),
                      h(FindingDisclosure, {
                        plugin: pl,
                        reviewItems: reviewIndex.byPlugin.get(n),
                        reviewContext: reviewIndex.token,
                        onReview: (item) =>
                          setReviewFocus({
                            contextToken: reviewIndex.token,
                            findingId: item.findingId,
                            nonce: ++sequence.current,
                          }),
                        focus:
                          mainFocus &&
                          mainFocus.contextToken === reviewIndex.token &&
                          reviewIndex.byId.get(mainFocus.findingId)
                            ?.pluginName === n
                            ? mainFocus
                            : null,
                        focusIndex: reviewIndex.byId.get(mainFocus?.findingId)
                          ?.findingIndex,
                      }),
                    ),
                  );
                }),
              ),
            ),
          ),
          h(Pager, {
            page,
            total: shown.length,
            pageSize,
            label: t("插件兼容性结果"),
            onPageChange: (next) =>
              setPagination({ report, filterKey, page: next }),
          }),
          h(ReportPreview, { data }),
          report.dshVersion === "0.3.0-rc.3"
            ? h(
                "details",
                { style: styles.annotationParagraph },
                h("summary", null, t("聊天模式找不到 compat_check？")),
                h(
                  "p",
                  null,
                  t(
                    "Web、Desktop 和 SDK 的内置 chat 只提供可用的 web_search 和 web_fetch。compat_check 返回 UNKNOWN_TOOL 时，请新建 standard 会话重试。自定义预设和恢复的会话需核对实际工具列表。",
                  ),
                ),
                h(
                  "p",
                  null,
                  t(
                    "仅凭 UNKNOWN_TOOL 不能判断插件失效。Native 直接调用 compat_check，PTC 在 run_code 中调用并用 inspect 输出结果。",
                  ),
                ),
              )
            : null,
          h(
            Fold,
            { title: t("报告与证据说明"), framed: false, keepMounted: true },
            () => h(EvidenceLegend),
          ),
        ),
        h(
          "div",
          { className: "compat-auxiliary", "aria-label": t("辅助工具与证据") },
          h(
            DeferredPanel,
            { title: t("依赖关系与潜在影响"), label: t("依赖关系与潜在影响") },
            () => h(DependencyPanel, { graph: report.dependencyGraph }),
          ),
          h(
            DeferredPanel,
            {
              title: t("发现的人工处置"),
              label: t("发现的人工处置"),
              active:
                reviewFocus &&
                reviewFocus.contextToken === reviewIndex.token &&
                reviewIndex.byId.has(reviewFocus?.findingId),
            },
            () =>
              h(FindingReviewPanel, {
                report: report,
                reviews: data.reviews,
                onSave: saveFindingReview,
                focus:
                  reviewFocus?.contextToken === reviewIndex.token
                    ? reviewFocus
                    : null,
                onLocateMain: locateMain,
              }),
          ),
        ),
        h(
          Fold,
          {
            title: t("报告说明与检查信息"),
            heading: true,
            className: "compat-report-information",
            "aria-label": t("报告说明与检查信息"),
            keepMounted: true,
          },
          h(
            "div",
            { style: styles.annotationParagraph },
            t("工具版本：{p0} · {p1}", {
              p0: data.toolVersion || t("未知"),
              p1: report.hasRuntimeSurface
                ? t("方法级证据含宿主运行时观测；以每条发现为准。")
                : t("方法级证据来自官方 API 契约目录，静态事实单独判定。"),
            }),
          ),
          h(
            "details",
            null,
            h("summary", { style: styles.annotation }, t("查看采样与检查信息")),
            h(
              "div",
              { style: styles.annotationParagraph },
              ((report.observation && report.observation.notes) || [])
                .map(evidenceNote)
                .join("；"),
            ),
            h(
              "div",
              { style: styles.annotationParagraph },
              t("对象来源：{p0}{p1}", {
                p0: profileSource(data.nodeModulesWhy) || t("未提供"),
                p1:
                  data.elapsedMs !== undefined
                    ? t(" · 耗时 {p0}ms", { p0: data.elapsedMs })
                    : "",
              }),
            ),
          ),
        ),
      ),
      h(
        "div",
        {
          className: "compat-auxiliary",
          hidden: view.active !== "upgrade",
          "data-view-panel": "upgrade",
        },
        h(
          Card,
          {
            "aria-label": t("升级前兼容性预检"),
            className: "compat-upgrade-card",
          },
          h(UpgradePreview, {
            data,
            open: view.upgradeOpen,
            onOpen: view.setUpgradeOpen,
          }),
        ),
      ),
      view.visited.has("verification")
        ? h(
            "div",
            {
              className: "compat-auxiliary",
              hidden: view.active !== "verification",
              "data-view-panel": "verification",
            },
            h(FunctionalHealthPanel, { report }),
          )
        : null,
      view.visited.has("history")
        ? h(
            "div",
            { hidden: view.active !== "history", "data-view-panel": "history" },
            h(ReportTime, { data }),
            h(HistoryTools, { data }),
          )
        : null,
    );
  }
  return { Table };
}
