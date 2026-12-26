import { createWorkflowUI, feedback } from "./workflow-ui.mjs";

/** Browser-safe React factory. Manual actions stay separate from kernel results. */
export function createFindingReviewPanel(React, ReviewContract, UI = {}) {
  const { h, t } = createWorkflowUI(React, UI);
  const labels = ReviewContract.REVIEW_STATUS_LABELS;
  const uiMessage = UI.uiMessage || t;
  const messageText = UI.messageText || ((value) => value);
  const draftKey = (token, id) => `${token}:${id}`;
  function ReviewRow({
    item,
    contextToken,
    onSave,
    disabled,
    draft,
    stale,
    onEdit,
    onDiscard,
    finding,
    focus,
    onLocateMain,
  }) {
    const root = React.useRef(null);
    React.useEffect(() => {
      if (focus && !stale) {
        root.current?.scrollIntoView?.({ block: "center" });
        root.current?.focus?.({ preventScroll: true });
      }
    }, [focus?.nonce]);
    const status = draft?.status ?? item.record?.status ?? "pending";
    const note = draft?.note ?? item.note ?? "";
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");
    const [message, setMessage] = React.useState("");
    const current = React.useRef(null);
    current.current = { contextToken, findingId: item.findingId, stale };
    const save = async () => {
      if (busy || disabled || stale) return;
      const target = { contextToken, findingId: item.findingId };
      try {
        const input = ReviewContract.validateReviewInput({
          ...target,
          status,
          note,
        });
        setBusy(true);
        setError("");
        setMessage("");
        await onSave(input);
        if (
          current.current.contextToken === target.contextToken &&
          current.current.findingId === target.findingId &&
          !current.current.stale
        )
          setMessage(uiMessage("人工处置已保存"));
      } catch (reason) {
        if (
          current.current.contextToken === target.contextToken &&
          current.current.findingId === target.findingId &&
          !current.current.stale
        )
          setError(reason?.message || t("保存人工处置失败"));
      } finally {
        setBusy(false);
      }
    };
    return h(
      "article",
      {
        ref: root,
        tabIndex: -1,
        "data-review-context": contextToken,
        "data-review-focused": !!focus,
        "data-review-finding": item.findingId,
        "data-review-stale": stale,
        className: "compat-review-item",
        style: {
          border: "1px solid hsl(var(--dsc-border))",
          padding: "12px",
          marginBottom: "10px",
          borderRadius: "6px",
        },
      },
      h(
        "strong",
        null,
        t("{p0}@{p1} · 发现 {p2} · {p3}", {
          p0: item.pluginName,
          p1: item.pluginVersion,
          p2: item.findingIndex + 1,
          p3: t(labels[item.status]) || item.status,
        }),
      ),
      finding
        ? h(
            "p",
            null,
            t("类别：{p0} · API：{p1} · 源码：{p2}", {
              p0:
                ReviewContract.categoryLabel?.(finding.category) ||
                finding.category,
              p1: finding.service
                ? [finding.service, finding.method].filter(Boolean).join(".")
                : t("声明/loader事实"),
              p2: finding.location
                ? `${finding.location.file}:${finding.location.line}`
                : t("未提供位置"),
            }),
          )
        : null,
      !stale && typeof onLocateMain === "function"
        ? h(
            "button",
            {
              type: "button",
              "data-main-link": item.findingId,
              style: { marginRight: "8px" },
              onClick: () => onLocateMain(contextToken, item.findingId),
            },
            t("返回主结果"),
          )
        : null,
      stale
        ? h(
            "p",
            { role: "status" },
            t(
              "草稿已过期：原报告或发现已变化。不会保存到当前发现；请复制后在新发现中重新核实，或显式放弃草稿。",
            ),
          )
        : null,
      item.reviewReason
        ? h(
            "p",
            { role: "status" },
            (UI.evidenceNote || ((v) => v))(item.reviewReason),
          )
        : null,
      item.record
        ? h(
            "p",
            null,
            t("原记录：{p0} · {p1} · {p2}{p3}", {
              p0: t(labels[item.record.status]),
              p1: item.record.updatedAt,
              p2: item.record.note.slice(0, 160),
              p3:
                item.record.note.length > 160 ? t("…（完整依据见编辑框）") : "",
            }),
          )
        : null,
      item.history?.length
        ? h(
            "details",
            null,
            h(
              "summary",
              null,
              t("旧处置摘要（{p0}；完整依据见历史处置）", {
                p0: item.historyCount || item.history.length,
              }),
            ),
            item.history.map((record) =>
              h(
                "p",
                { key: record.findingId },
                `${record.pluginName}@${record.pluginVersion} · ${t(labels[record.status])} · ${record.updatedAt} · ${record.note}${record.noteTruncated ? "…" : ""}`,
              ),
            ),
          )
        : null,
      h(
        "label",
        null,
        t("人工状态 "),
        h(
          "select",
          {
            "aria-label": t("{p0} 发现 {p1} 人工状态", {
              p0: item.pluginName,
              p1: item.findingIndex + 1,
            }),
            value: status,
            disabled: busy || (!stale && disabled),
            onChange: (e) => {
              onEdit({ status: e.target.value, note });
              setMessage("");
            },
          },
          Object.keys(labels)
            .filter((x) => x !== "needs-review")
            .map((value) =>
              h("option", { key: value, value }, t(labels[value])),
            ),
        ),
      ),
      h(
        "label",
        { className: "compat-review-note" },
        t("核实依据 "),
        h("textarea", {
          "aria-label": t("{p0} 发现 {p1} 核实依据", {
            p0: item.pluginName,
            p1: item.findingIndex + 1,
          }),
          value: note,
          maxLength: ReviewContract.REVIEW_LIMITS.note,
          disabled: busy || (!stale && disabled),
          rows: 3,
          style: { display: "block", width: "100%" },
          onChange: (e) => {
            onEdit({ status, note: e.target.value });
            setMessage("");
          },
        }),
      ),
      h(
        "button",
        { type: "button", disabled: busy || disabled || stale, onClick: save },
        busy ? t("保存中…") : t("保存人工处置"),
      ),
      draft
        ? h(
            "button",
            {
              type: "button",
              onClick: async () => {
                try {
                  if (!globalThis.navigator?.clipboard?.writeText)
                    throw new Error(
                      t("当前浏览器无法复制，请选择核实依据后手动复制"),
                    );
                  await navigator.clipboard.writeText(
                    t("{p0}@{p1} · 发现 {p2} · {p3}\n{p4}", {
                      p0: item.pluginName,
                      p1: item.pluginVersion,
                      p2: item.findingIndex + 1,
                      p3: t(labels[status]),
                      p4: note,
                    }),
                  );
                  setMessage(
                    uiMessage("草稿已复制；请在当前发现中重新核实后保存"),
                  );
                } catch (reason) {
                  setError(reason?.message || t("复制失败，请手动复制"));
                }
              },
            },
            t("复制草稿"),
          )
        : null,
      draft
        ? h(
            "button",
            {
              type: "button",
              disabled: busy,
              onClick: () => {
                onDiscard();
                setError("");
                setMessage("");
              },
            },
            t("放弃草稿"),
          )
        : null,
      feedback(h, {
        busy: busy && t("保存中…"),
        error,
        notice: message && messageText(message),
      }),
    );
  }
  return function FindingReviewPanel({
    report,
    reviews,
    onSave,
    focus,
    onLocateMain,
  }) {
    const [pluginFilter, setPluginFilter] = React.useState("");
    const [statusFilter, setStatusFilter] = React.useState("all");
    const [focused, setFocused] = React.useState(null);
    const [notice, setNotice] = React.useState("");
    const [saved, setSaved] = React.useState(null);
    const [drafts, setDrafts] = React.useState(() => new Map());
    const [limit, setLimit] = React.useState(20);
    const [historyOpen, setHistoryOpen] = React.useState(false);
    const [historyLimit, setHistoryLimit] = React.useState(20);
    const current = React.useRef(null);
    current.current = {
      token: reviews?.contextToken,
      revision: reviews?.revision,
    };
    React.useEffect(() => {
      setSaved(null);
    }, [reviews?.contextToken, reviews?.revision]);
    React.useEffect(() => {
      setFocused(null);
      setNotice("");
      setLimit(20);
      setHistoryOpen(false);
      setHistoryLimit(20);
    }, [reviews?.contextToken]);
    React.useEffect(() => {
      if (
        focus &&
        focus.contextToken === reviews?.contextToken &&
        Array.isArray(reviews?.items) &&
        reviews?.items?.some((item) => item.findingId === focus.findingId)
      ) {
        setPluginFilter("");
        setStatusFilter("all");
        setFocused(focus);
      }
    }, [focus?.nonce]);
    const candidate =
      saved && saved.contextToken === reviews?.contextToken ? saved : reviews;
    const valid =
      candidate != null &&
      ReviewContract.validateReviewEnvelope(candidate, report);
    const active = valid ? candidate : null;
    if (candidate == null && !drafts.size) return null;
    const discard = (key) =>
      setDrafts((previous) => {
        const next = new Map(previous);
        next.delete(key);
        return next;
      });
    const save = async (input) => {
      const requestedRevision = current.current.revision;
      const result = await onSave(input),
        next = result?.reviews || result;
      if (!ReviewContract.validateReviewEnvelope(next, report))
        throw new Error(t("保存响应无效"));
      if (next.error) throw new Error(next.error);
      if (
        current.current.token !== input.contextToken ||
        next.contextToken !== input.contextToken
      )
        throw new Error(t("报告已变化，请重新核实"));
      if (
        current.current.revision !== requestedRevision &&
        current.current.revision !== next.revision
      )
        throw new Error(t("人工处置记录已变化，草稿已保留；请刷新核实后重试"));
      setSaved(next);
      setNotice(
        uiMessage("人工处置已保存；筛选仅改变处置列表，原始风险仍完整保留。"),
      );
      setDrafts((previous) => {
        const key = draftKey(input.contextToken, input.findingId),
          draft = previous.get(key);
        if (
          !draft ||
          draft.status !== input.status ||
          draft.note.trim() !== input.note
        )
          return previous;
        const remaining = new Map(previous);
        remaining.delete(key);
        return remaining;
      });
      return next;
    };
    const items = (active?.items || []).filter(
      (item) =>
        !report?.plugins || Object.hasOwn(report.plugins, item.pluginName),
    );
    const token = active?.contextToken;
    const currentItems = new Map(
      items.map((item) => [draftKey(token, item.findingId), item]),
    );
    const filtered = items.filter(
      (item) =>
        item.pluginName
          .toLowerCase()
          .includes(pluginFilter.trim().toLowerCase()) &&
        (statusFilter === "all" || item.status === statusFilter),
    );
    const locateFinding = (item) =>
      report?.plugins?.[item.pluginName]?.findings?.[item.findingIndex];
    const rows = [...drafts].map(([key, draft]) => ({
      key,
      item: currentItems.get(key) || draft.item,
      contextToken: draft.contextToken,
      draft,
      finding: currentItems.has(key)
        ? locateFinding(currentItems.get(key))
        : draft.finding,
      stale: !currentItems.has(key) || !!active?.error,
    }));
    const visibleItems = filtered.slice(0, limit);
    const target =
      focused?.contextToken === token &&
      items.find((item) => item.findingId === focused.findingId);
    if (target && !visibleItems.includes(target)) visibleItems.push(target);
    for (const item of visibleItems) {
      const key = draftKey(token, item.findingId);
      if (!drafts.has(key))
        rows.push({
          key,
          item,
          finding: locateFinding(item),
          contextToken: token,
          stale: false,
        });
    }
    return h(
      "section",
      { "aria-label": t("发现的人工处置"), style: { marginTop: "16px" } },
      h("h3", null, t("发现的人工处置")),
      h(
        "p",
        null,
        t(
          "人工记录仅供核实追踪，不改变内核发现、总结论、退出码、基线或兼容性豁免；新风险仍完整显示。",
        ),
      ),
      valid && !active?.error && items.length
        ? h(
            "div",
            { className: "compat-toolbar" },
            h("input", {
              "aria-label": t("筛选处置插件"),
              placeholder: t("筛选处置插件名称"),
              value: pluginFilter,
              onChange: (e) => {
                setPluginFilter(e.target.value);
                setLimit(20);
                setFocused(null);
              },
            }),
            h(
              "select",
              {
                "aria-label": t("筛选人工状态"),
                value: statusFilter,
                onChange: (e) => {
                  setStatusFilter(e.target.value);
                  setLimit(20);
                  setFocused(null);
                },
              },
              h("option", { value: "all" }, t("全部人工状态")),
              Object.entries(labels).map(([value, label]) =>
                h("option", { key: value, value }, t(label)),
              ),
            ),
            h(
              "button",
              {
                type: "button",
                onClick: () => {
                  setPluginFilter("");
                  setStatusFilter("all");
                  setLimit(20);
                  setFocused(null);
                },
              },
              t("清除处置筛选"),
            ),
          )
        : null,
      h(
        "p",
        null,
        t("符合筛选 {p0} / {p1} 条；未保存草稿始终保留，筛选不改变原始风险。", {
          p0: filtered.length,
          p1: items.length,
        }),
      ),
      notice ? h("p", { role: "status" }, messageText(notice)) : null,
      !valid
        ? h(
            "p",
            { role: "alert" },
            t("人工处置数据无效或暂不可用；保留未保存草稿，请刷新后重试。"),
          )
        : active.error
          ? h("p", { role: "alert" }, active.error)
          : null,
      rows.length
        ? rows.map((row) =>
            h(ReviewRow, {
              ...row,
              focus:
                focused?.contextToken === row.contextToken &&
                focused.findingId === row.item.findingId
                  ? focused
                  : null,
              onLocateMain,
              onSave: save,
              disabled:
                !!active?.error || !valid || typeof onSave !== "function",
              onDiscard: () => discard(row.key),
              onEdit: (edit) =>
                setDrafts((previous) => {
                  const next = new Map(previous);
                  if (
                    !row.stale &&
                    edit.status === (row.item.record?.status || "pending") &&
                    edit.note === (row.item.note || "")
                  )
                    next.delete(row.key);
                  else
                    next.set(row.key, {
                      ...edit,
                      item: row.draft?.item || row.item,
                      contextToken: row.contextToken,
                      finding: row.draft?.finding || row.finding,
                    });
                  return next;
                }),
            }),
          )
        : h(
            "p",
            null,
            items.length
              ? t("没有符合筛选的处置发现。")
              : t("当前没有可处置的发现。"),
          ),
      filtered.length > limit
        ? h(
            "button",
            { type: "button", onClick: () => setLimit((n) => n + 20) },
            t("显示更多处置（已显示 {p0} / {p1}）", {
              p0: Math.min(limit, filtered.length),
              p1: filtered.length,
            }),
          )
        : null,
      active?.history?.length
        ? h(
            "details",
            {
              open: historyOpen,
              onToggle: (e) => setHistoryOpen(e.target.open),
            },
            h(
              "summary",
              null,
              t("历史处置完整依据（{p0}）", { p0: active.history.length }),
            ),
            historyOpen
              ? active.history
                  .slice(0, historyLimit)
                  .map((record) =>
                    h(
                      "p",
                      { key: record.findingId },
                      `${record.pluginName}@${record.pluginVersion} · ${t(labels[record.status])} · ${record.updatedAt} · ${record.note}`,
                    ),
                  )
              : null,
            historyOpen && active.history.length > historyLimit
              ? h(
                  "button",
                  {
                    type: "button",
                    onClick: () => setHistoryLimit((n) => n + 20),
                  },
                  t("显示更多历史处置"),
                )
              : null,
          )
        : null,
    );
  };
}
