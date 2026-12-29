import { t, builtin, localeStore } from "../i18n/runtime.mjs";
/** Shared report typography and bounded finding presentation. */
import * as React from "react";
import { ui, Pager, Fold, Badge as StatusBadge } from "./ui/index.jsx";
import { nextSteps } from "../../../lib/finding-guidance.mjs";
import { evidenceNote, findingExplanation } from "../i18n/presentation.mjs";
const FindingGuidance = { nextSteps };
const h = (type, props, ...children) =>
  React.createElement(ui[type] || type, props, ...children);

const useMemo = (compute, deps) =>
  (React.useMemo || ((fn) => fn()))(compute, [...deps, localeStore.locale()]);

var VERDICT = {
  broken: {
    get text() {
      return t("不兼容");
    },
    color: "#dc2626",
  },
  partial: {
    get text() {
      return t("部分可用");
    },
    color: "#d97706",
  },
  unknown: {
    get text() {
      return t("未知");
    },
    color: "#6b7280",
  },
  ok: {
    get text() {
      return t("可用");
    },
    color: "#16a34a",
  },
};

var SEVERITY = {
  fatal: "致命",
  "feature-dead": "功能失效",
  degraded: "降级",
};

var CATEGORY = {
  "api-migration": "API迁移风险",
  "api-argument-invalid": "API参数不符",
  "api-option-unsupported": "版本选项未支持",
  "host-service-missing": "服务缺失",
  "host-method-missing": "方法缺失",
  "unprovided-dependency": "依赖服务待确认",
  "declaration-mismatch": "声明与实测不符",
  "declared-incompatible": "版本声明不支持",
  "client-entry-missing": "客户端入口不可交付",
  "host-entry-inactive": "宿主条目未激活",
};

function mergeStyle() {
  var out = {};
  for (var i = 0; i < arguments.length; i++) {
    var a = arguments[i];
    if (!a) continue;
    for (var k in a)
      if (Object.prototype.hasOwnProperty.call(a, k)) out[k] = a[k];
  }
  return out;
}

var styles = {
  root: { minWidth: 0 },
  head: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
    marginBottom: "10px",
  },
  title: { fontSize: "var(--dsc-font-heading)", fontWeight: 600 },
  annotation: {
    color: "hsl(var(--dsc-muted-foreground))",
    fontSize: "var(--dsc-font-body)",
  },
  annotationParagraph: {
    color: "hsl(var(--dsc-muted-foreground))",
    fontSize: "var(--dsc-font-body)",
    marginTop: "10px",
  },
  btn: {},
  table: {},
  th: {},
  td: {},
  mono: {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "var(--dsc-font-body)",
    overflowWrap: "anywhere",
  },
  pill: {},
  paragraph: {
    color: "hsl(var(--dsc-foreground))",
    fontSize: "var(--dsc-font-body)",
    marginTop: "10px",
  },
  err: {
    padding: "12px",
    border: "1px solid #dc262640",
    borderRadius: "8px",
    background: "#dc262608",
    fontSize: "var(--dsc-font-body)",
  },
  hint: { color: "hsl(var(--dsc-muted-foreground))", padding: "12px 0" },
  finding: {
    marginTop: "12px",
    paddingTop: "10px",
    borderTop: "1px solid hsl(var(--dsc-border))",
  },
  evidence: {
    color: "hsl(var(--dsc-foreground))",
    fontSize: "var(--dsc-font-body)",
  },
  body: {
    color: "hsl(var(--dsc-foreground))",
    fontSize: "var(--dsc-font-body)",
    marginTop: "4px",
  },
};

function Sev(p) {
  var s = p.severity;
  var color =
    s === "fatal" ? "#dc2626" : s === "feature-dead" ? "#d97706" : "#6b7280";
  return h(
    "span",
    { style: { color: color, fontWeight: 600 } },
    builtin(SEVERITY[s]) || s,
  );
}

function Coverage(p) {
  var c = p.plugin.coverage;
  if (!c) return null;
  return h(
    "div",
    { style: styles.body },
    t("证据覆盖：{p0}；已验证调用 {p1}", {
      p0: c.status === "complete" ? t("完整") : t("有限"),
      p1: c.verifiedCalls,
    }),
    c.limitations.length
      ? h(
          "details",
          null,
          h(
            "summary",
            { style: { cursor: "pointer" } },
            t("覆盖限制（{p0}）", { p0: c.limitations.length }),
          ),
          c.limitations.map(function (note, i) {
            return h(
              "div",
              { key: i },
              t("覆盖限制：{p0}", { p0: evidenceNote(note) }),
            );
          }),
        )
      : null,
  );
}

function EvidenceLegend() {
  return h(
    "div",
    { style: styles.paragraph },
    t(
      "确定（certain）可由明确静态事实或合格运行时观测支持；疑似（suspected）表示当前证据不足以确定该条发现。",
    ),
    t(
      "影响依据：实测（measured）须有对应观测，推断（inferred）不等于业务影响已实测。",
    ),
    t(
      "未观测不等于缺失；没有已验证调用仍可能存在服务依赖或客户端功能；调用核验和覆盖完整均不等于业务验收通过。",
    ),
  );
}

function PagedList({ items, label, renderItem, focusIndex, focus }) {
  const completed = React.useRef(null);
  const [selection, setSelection] = React.useState(null);
  const page =
    selection?.items === items
      ? Math.min(selection.page, Math.max(0, Math.ceil(items.length / 50) - 1))
      : 0;
  React.useEffect(() => {
    if (
      !focus ||
      completed.current === focus.nonce ||
      !Number.isInteger(focusIndex) ||
      focusIndex < 0 ||
      focusIndex >= items.length
    )
      return;
    const targetPage = Math.floor(focusIndex / 50);
    if (page !== targetPage) {
      setSelection({ items, page: targetPage });
      return;
    }
    const node = Array.from(
      globalThis.document?.querySelectorAll?.("[data-finding-id]") || [],
    ).find(
      (node) =>
        node.dataset.findingId === focus.findingId &&
        node.dataset.findingContext === focus.contextToken,
    );
    node?.scrollIntoView?.({ block: "center" });
    node?.focus?.({ preventScroll: true });
    completed.current = focus.nonce;
  }, [focus?.nonce, page, items]);
  const start = page * 50;
  return h(
    "div",
    { "data-paged-list": label },
    items
      .slice(start, start + 50)
      .map((item, i) => renderItem(item, start + i)),
    h(Pager, {
      page,
      total: items.length,
      label,
      onPageChange: (next) => setSelection({ items, page: next }),
    }),
  );
}

export function SourceLocation({ location }) {
  return location
    ? h(Fold, { title: t("源码位置"), framed: false }, () =>
        h("code", { style: styles.mono }, location.file + ":" + location.line),
      )
    : null;
}
function Findings(p) {
  var pl = p.plugin;
  if (!pl.findings || pl.findings.length === 0) {
    var parts = [
      p.hideCoverage ? null : h(Coverage, { key: "coverage", plugin: pl }),
    ];
    if (pl.vacuous) {
      parts.push(
        h(
          "div",
          { key: "v", style: styles.evidence },
          t(
            "本轮未发现冲突，但没有已验证调用；插件仍可能依赖 DSH 服务或包含未验证的客户端功能，不能据此确认业务可用。",
          ),
        ),
      );
    }
    var noCalls = Object.keys(pl.resolved || {})
      .map(function (k) {
        return pl.resolved[k];
      })
      .filter(function (c) {
        return c.disposition === "no-calls";
      });
    if (noCalls.length) {
      parts.push(
        h(
          "div",
          { key: "n", style: styles.body },
          t("无证据可判（只出现名字，没有调用点）：{p0}", {
            p0: noCalls
              .map(function (c) {
                return c.service;
              })
              .join("、"),
          }),
        ),
      );
    }
    if (pl.clientSide && pl.clientSide.length) {
      parts.push(
        h(
          "div",
          { key: "c", style: styles.body },
          t("客户端半边（命令行测不到，需界面验证）：{p0}", {
            p0: pl.clientSide
              .map(function (c) {
                return c.service;
              })
              .join("、"),
          }),
        ),
      );
    }
    return parts.length ? h("div", null, parts) : null;
  }
  return h(
    "div",
    null,
    p.hideCoverage ? null : h(Coverage, { plugin: pl }),
    h(PagedList, {
      items: pl.findings,
      label: p.label || t("插件发现"),
      focus: p.focus,
      focusIndex: p.focusIndex,
      renderItem: function (f, i) {
        const impact = findingExplanation(f, "impact"),
          basis = findingExplanation(f, "basis");
        var api = f.service
          ? f.method
            ? f.service + "." + f.method
            : f.service
          : t("(包声明)");

        return h(
          "div",
          {
            key: i,
            style: styles.finding,
            "data-compat-finding": i + 1,
            tabIndex: p.reviewItems?.has(i) ? -1 : undefined,
            "data-finding-id": p.reviewItems?.get(i)?.findingId,
            "data-finding-context": p.reviewContext,
          },
          p.reviewItems?.has(i)
            ? h(
                "button",
                {
                  type: "button",
                  "data-review-link": p.reviewItems.get(i).findingId,
                  onClick: () => p.onReview(p.reviewItems.get(i)),
                },
                t("核实与人工处置"),
              )
            : null,
          h(Sev, { severity: f.severity }),
          h(
            "span",
            null,
            " " + (builtin(CATEGORY[f.category]) || f.category) + " ",
          ),
          h("code", { style: styles.mono }, api),

          h(
            "span",
            {
              className: "compat-certainty",
              style: styles.evidence,
              title:
                f.certainty === "certain"
                  ? t(
                      "当前证据足以支持该条发现，可来自明确静态事实或合格运行时观测；不等于影响已实测。",
                    )
                  : t(
                      "当前证据不足以确定该条发现；存在运行时观测也不代表该调用已验证。",
                    ),
            },
            f.certainty === "certain" ? t(" [确定]") : t(" [疑似]"),
          ),
          h(SourceLocation, { location: f.location }),
          f.impact
            ? h(
                "div",
                {
                  style: styles.body,
                  title: impact !== f.impact ? f.impact : undefined,
                },
                (f.impactBasis === "measured"
                  ? t("影响（实测）：")
                  : f.impactBasis === "inferred"
                    ? t("影响（推断，非实测）：")
                    : t("影响（依据未提供）：")) + impact,
              )
            : null,
          f.basis
            ? h(
                "div",
                {
                  style: styles.body,
                  title: basis !== f.basis ? f.basis : undefined,
                },
                t("依据：{p0}", { p0: basis }),
              )
            : null,
          h(
            "div",
            { style: { marginTop: "6px" } },
            h("strong", null, t("下一步核实")),
            h(
              "ol",
              { style: { margin: "4px 0", paddingLeft: "22px" } },
              FindingGuidance.nextSteps(f).map(function (step, j) {
                return h("li", { key: j }, builtin(step));
              }),
            ),
          ),
        );
      },
    }),
  );
}
function FindingDisclosure({ plugin, focus, ...props }) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (focus) setOpen(true);
  }, [focus?.nonce]);
  return h(
    Fold,
    {
      title: t("查看 {p0} 条发现与未验证项", { p0: plugin.findings.length }),
      framed: false,
      open,
      onOpenChange: setOpen,
    },
    () => h(Findings, { ...props, plugin, focus, hideCoverage: true }),
  );
}
export {
  FindingDisclosure,
  h,
  useMemo,
  VERDICT,
  SEVERITY,
  CATEGORY,
  mergeStyle,
  styles,
  Sev,
  Coverage,
  EvidenceLegend,
  PagedList,
  Findings,
};
