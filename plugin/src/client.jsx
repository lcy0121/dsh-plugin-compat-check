import {
  watchPanel,
  resolveSubject as pickPlugin,
  SETTINGS_TAB,
} from "./slot-adapter.mjs";
import {
  baselineText,
  evidenceNote,
  baselineDetail,
  baselineBadge,
} from "./i18n/presentation.mjs";
import { useLocale } from "./i18n/locale.jsx";
import { t, builtin } from "./i18n/runtime.mjs";
import {
  h,
  styles,
  VERDICT,
  CATEGORY,
  mergeStyle,
  Findings,
  EvidenceLegend,
} from "./components/report-common.jsx";
import { createReportPanels } from "./panels/report.jsx";
import * as React from "react";
import { createReportStore } from "./report-store.mjs";
import { assertEnvelope, catalogLines } from "../../lib/contracts.mjs";
import { validateDependencyGraph } from "../../lib/dependency-graph.mjs";
import {
  REVIEW_STATUS_LABELS,
  REVIEW_LIMITS,
  validateReviewInput,
  validateReviewEnvelope,
} from "../../lib/finding-review.mjs";
import {
  validateFunctionalHealthResult,
  canonicalFunctionalManifest,
  functionalFailure,
} from "../../lib/functional-health-contract.mjs";
import { validateBusinessVerification } from "../../lib/business-verification.mjs";
import * as WorkflowPanelFactory from "../../lib/workflow-panels.mjs";
import { ui, Badge as StatusBadge, Scope } from "./components/ui/index.jsx";
const ReportContract = { assertEnvelope, catalogLines };

const DependencyGraphContract = { validateDependencyGraph };
const FindingReviewContract = {
  categoryLabel: (value) => builtin(CATEGORY[value]) || value,
  REVIEW_STATUS_LABELS,
  REVIEW_LIMITS,
  validateReviewInput,
  validateReviewEnvelope,
};
const FunctionalHealthContract = {
  validateBusinessVerification,
  validateFunctionalHealthResult,
  canonicalFunctionalManifest,
  functionalFailure,
};

const memo = (component) =>
  (React.memo || ((value) => value))(function LocalizedPanel(props) {
    useLocale();
    return component(props);
  });

var DependencyPanel = memo(
  WorkflowPanelFactory.createDependencyPanel(
    React,
    DependencyGraphContract,
    ui,
  ),
);
var FindingReviewPanel = memo(
  WorkflowPanelFactory.createFindingReviewPanel(
    React,
    FindingReviewContract,
    ui,
  ),
);
var FunctionalHealthPanel = memo(
  WorkflowPanelFactory.createFunctionalHealthPanel(
    React,
    FunctionalHealthContract,
    ui,
  ),
);

const { Table } = createReportPanels({
  ReviewContract: FindingReviewContract,
  DependencyPanel,
  FindingReviewPanel,
  FunctionalHealthPanel,
  Badge,
});
var SLOT = SETTINGS_TAB;
var LABEL = t("兼容性");
var ROUTE = "/plugin-compat-check/report";
var SLOT_DETAIL = "plugins.detail.section";
var SLOT_DETAIL_BADGE = "plugins.detail.badge";

// 渲染侧标记：只在我们的组件体里设置。页面上出现同名文字**不能**证明
// 是我们渲染的，验收还会检查组件本身留下的 DOM 标记。
function mark(extra) {
  try {
    var prev = window.__COMPAT_CHECK__ || {};
    var next = { slot: SLOT, label: LABEL };
    for (var k in prev)
      if (
        Object.prototype.hasOwnProperty.call(prev, k) &&
        prev[k] !== null &&
        prev[k] !== undefined
      )
        next[k] = prev[k];
    for (var j in extra) {
      if (!Object.prototype.hasOwnProperty.call(extra, j)) continue;
      // ⚠️ `null` **不覆盖**已有值。早先这里用 Object.assign，于是
      // 一次 `detailFor: null` 的渲染会把前一次好好的诊断信息抹掉 ——
      // 而"诊断信息自己把证据抹掉"恰恰是最难查的那种。
      if (extra[j] === null || extra[j] === undefined) continue;
      next[j] = extra[j];
    }
    next.at = Date.now();
    window.__COMPAT_CHECK__ = next;
  } catch (error) {
    /* 诊断绝不影响渲染 */
  }
}

/** C3 · 详情页 section：这个插件的完整结论 + 每条发现的证据 */
function acceptPayload(data) {
  try {
    return ReportContract.assertEnvelope(data);
  } catch (error) {
    console.warn(
      "[dsh-plugin-compat-check] invalid report",
      String((error && error.message) || error),
    );
    throw new Error(
      t(
        "无法读取体检报告：报告格式或版本不受支持，请刷新页面并确认宿主与插件版本一致。",
      ),
    );
  }
}

function useCompatibility(store, active = true, route = ROUTE) {
  const entry = store.target(route);
  const state = React.useState({ route, value: entry.snapshot() });
  const subscription = React.useRef(null);
  React.useEffect(() => {
    const current = store.target(route);
    const handle = current.subscribe((value) => state[1]({ route, value }), {
      visible: active,
    });
    subscription.current = handle;
    return () => {
      handle.unsubscribe();
      if (subscription.current === handle) subscription.current = null;
    };
  }, [route, store]);
  React.useEffect(() => {
    subscription.current?.setVisible(active);
  }, [active]);
  const reload = React.useCallback(
    (force = true) => store.target(route).refresh(force),
    [route, store],
  );
  return {
    value: state[0].route === route ? state[0].value : entry.snapshot(),
    reload,
  };
}

// Presentation-only pages retain the full canonical arrays for export and counts.

/** 结论档位 → 角标的颜色与文字（多处共用，避免文案分叉） */
function verdictOf(plugin) {
  if (!plugin) return null;
  return VERDICT[plugin.verdict] || VERDICT.unknown;
}

/** 详情页要的是**单个插件**的结论；数据源与总览表同一个路由，所以不可能两边不一致。 */
function usePluginState(props) {
  return useCompatibility(props.reportStore, props.reportVisible !== false);
}

/**
 * C4 · 基线角标：回答「**和上次比变了没有**」，并给出方向。
 *
 * 规则是 docs/Plan.md §2 第 5 题的落地：**任何变化都打**，不只是变差。
 * 只有变差才亮会漏掉"某个插件被修好了、你可以放心留着了" —— 那同样是用户要知道的事。
 * 没有基线时**不打**角标，但要说清是「还没比过」而不是「没问题」。
 */
function Badge(p) {
  var b = p.baseline;
  if (!b) return null;
  if (b.note) {
    return h(
      "div",
      {
        style: mergeStyle(styles.body, {
          marginTop: 0,
          marginBottom: "8px",
        }),
      },
      baselineText(b.note),
    );
  }
  if (b.error) {
    return h(
      "div",
      { style: styles.body },
      t("基线差分没算成：{p0}", { p0: b.error }),
    );
  }
  var badge = b.badge || {};
  if (!badge.show) {
    return h(
      "div",
      {
        style: mergeStyle(styles.body, {
          marginTop: 0,
          marginBottom: "8px",
        }),
      },
      baselineDetail(b) || t("与上次相比没有任何变化"),
    );
  }
  var color =
    badge.direction === "worse"
      ? "#dc2626"
      : badge.direction === "better"
        ? "#16a34a"
        : "#6b7280";
  var diff = b.diff || {};
  var lines = [];
  (diff.worsened || []).forEach(function (e) {
    lines.push(
      "↓ " +
        e.name +
        "@" +
        (e.versionFrom || "?") +
        "→" +
        (e.versionTo || "?") +
        "：" +
        evidenceNote(e.reason),
    );
    (e.newFindings || []).forEach(function (f) {
      lines.push(
        t("    新增：{p0} @ {p1}", { p0: f.key, p1: f.location || "—" }),
      );
    });
  });
  (diff.improved || []).forEach(function (e) {
    lines.push("↑ " + e.name + "：" + evidenceNote(e.reason));
  });
  (diff.added || []).forEach(function (e) {
    lines.push("+ " + e.name + "@" + e.version);
  });
  (diff.removed || []).forEach(function (e) {
    lines.push("− " + e.name + "@" + e.version);
  });
  return h(
    "div",
    { style: { marginBottom: "10px" } },
    h(
      StatusBadge,
      {
        tone:
          badge.direction === "worse"
            ? "broken"
            : badge.direction === "better"
              ? "ok"
              : "neutral",
      },
      baselineBadge(b),
    ),
    diff.dshVersionChanged
      ? h(
          "span",
          { style: mergeStyle(styles.body, { marginLeft: "8px" }) },
          "DSH " +
            (diff.dshVersionFrom || "?") +
            " → " +
            (diff.dshVersionTo || "?"),
        )
      : null,
    h(
      "div",
      {
        style: mergeStyle(styles.mono, {
          marginTop: "4px",
          whiteSpace: "pre-wrap",
        }),
      },
      lines.join("\n"),
    ),
  );
}

function DetailSection(props) {
  try {
    return DetailSectionBody(props);
  } catch (error) {
    // 组件体抛异常会被 React 静默丢弃（整棵子树消失），
    // 而"跑了但什么都没渲染"是最难查的形态。所以自己抓、自己报。
    mark({ detailSectionError: String((error && error.message) || error) });
    return h(
      "div",
      { style: styles.err },
      t("dsh-plugin-compat-check: 渲染时出错 —— {p0}", {
        p0: String((error && error.message) || error),
      }),
    );
  }
}

function DetailSectionBody(props) {
  var st = usePluginState(props);
  var data = st.value.data;
  var hit = pickPlugin(data, props);
  // 解析失败时把**看到的形状**记下来。角标静默不渲染是最难查的形态：
  // 页面看起来正常，只是少了个东西。所以把"为什么没匹配上"留成可查的证据。
  if (!hit) {
    try {
      var subj = props && props.subject;
      var pkg = subj && subj.pkg;
      mark({
        detailUnmatched: {
          hasProps: Boolean(props),
          hasSubject: Boolean(subj),
          subjectKind: (subj && subj.kind) || null,
          subjectId: (subj && subj.id) || null,
          pkgType: typeof pkg,
          pkgName: typeof pkg === "string" ? pkg : (pkg && pkg.name) || null,
          inReport: Boolean(data && data.report && data.report.plugins),
          pluginCount:
            data && data.report && data.report.plugins
              ? Object.keys(data.report.plugins).length
              : 0,
        },
      });
    } catch (e) {
      /* 诊断 */
    }
  }
  mark({ detailSectionRendered: true, detailFor: hit ? hit.name : null });

  if (st.value.phase === "loading") {
    return h(Progress, { label: t("正在体检…") });
  }
  if (st.value.phase === "error" || !data || data.ok === false) {
    return h(
      "div",
      { style: styles.err },
      t("拿不到体检结果（这是工具的问题，不是这个插件的结论）：{p0}", {
        p0: st.value.error || (data && data.error) || t("未知原因"),
      }),
    );
  }
  if (!hit) {
    // 找不到对应项**也要说明**，而不是渲染一个空白 ——
    // 空白会被读成"这个插件没问题"，而它其实是"我们没算出来"。
    return h(
      "div",
      { style: styles.body },
      t(
        "这个插件不在本次体检范围内（可能它不是带 dsh 清单的社区插件，或它的条目用了别的键名）。请以「兼容性」总览页为准。",
        {},
      ),
    );
  }
  var pl = hit.plugin;
  var v = verdictOf(pl);
  return h(
    "div",
    { style: styles.root, "data-compat-detail": hit.name },
    h(
      "div",
      { style: styles.head },
      h(StatusBadge, { tone: pl.verdict }, v.text),
      h(
        "span",
        { style: styles.annotation },
        t("dsh-plugin-compat-check · {p0} 条发现", {
          p0: (pl.findings || []).length,
        }),
      ),
      h(
        "button",
        {
          style: styles.btn,
          type: "button",
          onClick: function () {
            st.reload(true);
          },
        },
        t("重新检查"),
      ),
    ),
    h(Findings, { plugin: pl }),
    h(EvidenceLegend),
  );
}

/** C3 · 详情页角标：一行字，放在标题行 */
function DetailBadge(props) {
  var st = usePluginState(props);
  var data = st.value.data;
  var hit = pickPlugin(data, props);
  mark({
    detailBadgeRendered: true,
    detailBadgeFor: hit ? hit.name : null,
  });
  if (!hit) return null;
  var v = verdictOf(hit.plugin);
  if (!v) return null;
  return h(
    StatusBadge,
    {
      "data-compat-detail-badge": hit.name,
      tone: hit.plugin.verdict,
      title: "dsh-plugin-compat-check",
    },
    v.text,
  );
}

function Panel(props) {
  var st = useCompatibility(props.reportStore, props.reportVisible !== false);
  var value = st.value;
  mark({
    state: value.phase,
    renders: ((window.__COMPAT_CHECK__ || {}).renders || 0) + 1,
    // 验收要能断言"角标真的按差分管了"，所以把它的状态一起标出来
    badgeShow: Boolean(
      value.data &&
        value.data.baseline &&
        value.data.baseline.badge &&
        value.data.baseline.badge.show,
    ),
    badgeText:
      (value.data &&
        value.data.baseline &&
        value.data.baseline.badge &&
        value.data.baseline.badge.text) ||
      null,
  });

  if (value.phase === "loading" || (value.refreshing && !value.data?.ok)) {
    return h(
      "div",
      { style: styles.root },
      h(Progress, { label: t("正在体检已装插件……") }),
    );
  }
  if (value.phase === "error") {
    return h(
      "div",
      { style: styles.root },
      h(
        "div",
        {
          role: "alert",
          "data-feedback": "error",
          className: "compat-feedback",
          style: styles.err,
        },
        h(
          "div",
          { style: { fontWeight: 600, marginBottom: "4px" } },
          t("拿不到体检结果"),
        ),
        h("div", null, value.error),
        h(
          "div",
          { style: { marginTop: "6px", opacity: 0.75 } },
          t("这一条是工具本身的问题，不是插件的结论 —— 请不要据此判断兼容性。"),
        ),
      ),
      h(
        "button",
        {
          style: styles.btn,
          type: "button",
          onClick: function () {
            st.reload(true);
          },
        },
        t("重试"),
      ),
    );
  }
  var data = value.data;
  if (!data || data.ok === false) {
    return h(
      "div",
      { style: styles.root },
      h(
        "div",
        {
          role: "alert",
          "data-feedback": "error",
          className: "compat-feedback",
          style: styles.err,
        },
        h(
          "div",
          { style: { fontWeight: 600, marginBottom: "4px" } },
          t("体检没跑成"),
        ),
        h("div", null, (data && data.error) || t("未知原因")),
        h(
          "button",
          { type: "button", onClick: () => st.reload(true) },
          t("重试"),
        ),
      ),
    );
  }
  return h(Table, {
    data: data,
    refreshing: value.refreshing,
    recovered: value.recovered,
    onReload: function () {
      st.reload(true);
    },
  });
}

function Progress({ label }) {
  return h(
    "div",
    {
      role: "status",
      "aria-busy": true,
      "data-feedback": "busy",
      className: "compat-feedback",
      style: styles.hint,
    },
    h("progress", { "aria-label": label, style: { width: "100%" } }),
    label,
  );
}

function apply(ctx) {
  console.log("[dsh-plugin-compat-check] CLIENT-HALF-APPLIED");
  const store = createReportStore({ validate: acceptPayload });
  const itemEntries = () => ctx.slots.entries?.("plugins.item");
  const registered = new Set();
  function register(name, id, Comp, tag, options) {
    const spec = { name, id, ...options };
    const dispose = ctx.slots.register(spec, function ThemedSlot(props) {
      useLocale();
      const [visible, setVisible] = React.useState(
        typeof IntersectionObserver !== "function",
      );
      const mounted = React.useRef(false);
      if (visible) mounted.current = true;
      return h(
        Scope,
        { inline: tag === "detail-badge", onVisibilityChange: setVisible },
        mounted.current
          ? h(Comp, {
              ...props,
              itemEntries,
              reportStore: store,
              reportVisible: visible,
            })
          : h("span", {
              "aria-hidden": true,
              style: { display: "inline-block", height: "1px", width: "1px" },
            }),
      );
    });
    if (tag === "tab") SLOT = name;
    registered.add(name);
    mark({ slot: SLOT, registered: [...registered] });
    console.log("[dsh-plugin-compat-check] REGISTERED " + name);
    return () => {
      registered.delete(name);
      mark({ registered: [...registered] });
      if (typeof dispose === "function") dispose();
    };
  }
  const stop = watchPanel(ctx.slots, (name) =>
    register(name, "dsh-plugin-compat-check", Panel, "tab", {
      order: 1,
      label: () => t("兼容性"),
    }),
  );
  if (typeof ctx.effect === "function")
    ctx.effect(() => () => {
      stop();
      store.dispose();
    });
  for (const [name, tag, Comp] of [
    [SLOT_DETAIL, "detail", DetailSection],
    [SLOT_DETAIL_BADGE, "detail-badge", DetailBadge],
  ]) {
    try {
      ctx.slots.inject(name, () =>
        register(name, "dsh-plugin-compat-check/" + tag, Comp, tag),
      );
    } catch (error) {
      console.warn(
        "[dsh-plugin-compat-check] REGISTER-THREW " +
          name +
          " " +
          String(error),
      );
    }
  }
}

export { apply };
export const name = "dsh-plugin-compat-check";
export const inject = ["slots"];
