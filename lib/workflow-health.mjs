import { createWorkflowUI, feedback } from "./workflow-ui.mjs";

/** Offline UI for explicitly imported health evidence. Never starts a runner. */
export function createFunctionalHealthPanel(React, HealthContract, UI = {}) {
  const { h, t, Disclosure } = createWorkflowUI(React, UI);
  const statusLabels = {
    unverified: "未验证",
    "tested-pass": "所选检查通过",
    "tested-failed": "所选检查失败",
    error: "检查未完成",
    pass: "通过",
    failed: "失败",
  };
  function diagnosis(check, declaration) {
    const e = check.evidence;
    const status = t(statusLabels[check.status]);
    if (check.status === "error") return status;
    const observed =
      check.type === "http"
        ? `HTTP ${e.httpStatus}`
        : t("匹配 {p0} 个控件", { p0: e.count });
    if (check.status === "pass") return status + " · " + observed;
    const reason = e.reason ?? HealthContract.functionalFailure(declaration, e);
    const labels = {
      "service-unavailable": "服务不可用",
      "unexpected-status": "状态码不符",
      "invalid-json": "响应不是有效 JSON",
      "missing-pointer": "响应缺少指定字段",
      "unexpected-value": "响应字段值不符",
      "json-mismatch": "JSON 校验失败",
      "render-error": "页面渲染失败",
      "loading-timeout": "页面加载超时",
      "missing-control": "未找到控件",
      "count-mismatch": "控件数量不符",
      "unavailable-control": "控件不可用",
    };
    return [status, t(labels[reason] || "检查未完成"), observed].join(" · ");
  }
  function useRecord(label, maxKiB, validate) {
    const [result, setResult] = React.useState(null);
    const [error, setError] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const request = React.useRef(0);
    React.useEffect(
      () => () => {
        request.current++;
      },
      [],
    );
    const load = async (event) => {
      const file = event.target.files?.[0],
        id = request.current + 1;
      if (!file) return;
      request.current = id;
      event.target.value = "";
      setBusy(true);
      setError("");
      try {
        if (
          !Number.isSafeInteger(file.size) ||
          file.size < 1 ||
          file.size > maxKiB * 1024
        )
          throw new Error(t("记录超过大小限制（{p0} KiB）", { p0: maxKiB }));
        const parsed = JSON.parse(await file.text());
        await validate(parsed);
        if (request.current === id) setResult(parsed);
      } catch (reason) {
        if (request.current === id)
          setError(t("导入失败：{p0}", { p0: reason?.message || reason }));
      } finally {
        if (request.current === id) setBusy(false);
      }
    };
    return {
      result,
      clear() {
        request.current++;
        setResult(null);
        setError("");
        setBusy(false);
      },
      input: h(
        "div",
        null,
        h(
          "div",
          null,
          t(label),
          " ",
          h("input", {
            type: "file",
            accept: ".json,application/json",
            "aria-label": t(label),
            disabled: busy,
            onChange: load,
          }),
        ),
        feedback(h, {
          reviewable: true,
          busy: busy && t("正在核验记录…"),
          error:
            error &&
            (result
              ? t("{p0} 仍显示上次成功导入的记录。", { p0: error })
              : error),
          notice: result && t("记录已导入，仅供历史参考。"),
        }),
      ),
    };
  }
  const columns = ["静态兼容性", "运行时健康", "业务验证"];
  const reasonLabels = {
    "control-unavailable": "控件不可用",
    "request-failed": "请求失败",
    "not-persisted": "写入未生效",
    "reload-mismatch": "重载后状态不符",
  };
  function headings(labels) {
    return h(
      "thead",
      null,
      h(
        "tr",
        null,
        ...labels.map((label) =>
          h("th", { key: label, scope: "col" }, t(label)),
        ),
      ),
    );
  }
  const noFilters = { plugin: "", scenario: "", result: "" };
  const packageLabel = (row) => row.package + "@" + row.version;
  function scenarioLabel(row) {
    if (row.injected)
      return row.business === "pass" ? "注入故障未检出" : "注入故障";
    return row.business === "failed" ? "非注入异常" : "正常或恢复";
  }
  function matchesBusiness(row, { plugin, scenario, result }) {
    if (plugin && plugin !== packageLabel(row)) return false;
    if (
      scenario === "injected"
        ? !row.injected
        : scenario === "normal"
          ? row.injected
          : scenario && scenario !== row.caseId
    )
      return false;
    if (result === "unexpected")
      return !row.injected && row.business === "failed";
    if (result === "missed") return row.injected && row.business === "pass";
    if (result === "unverified")
      return row.runtime === "unverified" || row.business === "unverified";
    return !result || row.business === result;
  }
  function businessDetails(record, currentDsh, filters, setFilters) {
    const { summary, rows } = record;
    const visible = rows.filter((row) => matchesBusiness(row, filters));
    function select(key, label, choices) {
      return h(
        "select",
        {
          "aria-label": t(label),
          value: filters[key],
          onChange: (event) => {
            const value = event.target.value;
            setFilters((before) => ({ ...before, [key]: value }));
          },
        },
        choices.map(([value, text]) =>
          h("option", { key: value, value }, text),
        ),
      );
    }
    const unique = (project) =>
      [...new Set(rows.map(project))].sort().map((value) => [value, value]);
    return h(
      "div",
      { "data-business-verification": record.gate },
      h(
        "p",
        null,
        `DSH ${record.dshVersion} · compat-check ${record.toolVersion} · ${t(record.gate === "passed" ? "回归门禁通过" : "回归门禁未通过")}`,
      ),
      h(
        "p",
        { role: "status" },
        record.dshVersion === currentDsh
          ? t("仅展示固定样本的历史结果，不认证本机安装。")
          : t("样本宿主与当前 DSH 版本不同，仅供历史参考。"),
      ),
      h(
        "p",
        null,
        t("注入故障检出 {p0} · 漏报 {p1} · 误报 {p2} · 未验证 {p3}", {
          p0: summary.detected,
          p1: summary.missed,
          p2: summary.falsePositives,
          p3: summary.unverified,
        }),
      ),
      h(
        "p",
        null,
        t(
          "未标记静态风险不代表业务通过。门禁仅核对固定样本的故障检出和正常表现。",
        ),
      ),
      h(
        Disclosure,
        { title: t("业务验证明细"), count: t("{p0} 项", { p0: rows.length }) },
        () =>
          h(
            "div",
            null,
            h(
              "div",
              { className: "compat-toolbar" },
              select("plugin", "按样本插件筛选", [
                ["", t("全部样本插件")],
                ...unique(packageLabel),
              ]),
              select("scenario", "按业务场景筛选", [
                ["", t("全部业务场景")],
                ["injected", t("注入故障")],
                ["normal", t("正常或恢复")],
                ...unique((row) => row.caseId),
              ]),
              select("result", "按业务结果筛选", [
                ["", t("全部业务结果")],
                ["unexpected", t("非注入异常")],
                ["missed", t("注入故障未检出")],
                ["failed", t("失败")],
                ["pass", t("通过")],
                ["unverified", t("请求未验证")],
              ]),
              h(
                "button",
                { type: "button", onClick: () => setFilters(noFilters) },
                t("清除业务筛选"),
              ),
            ),
            h(
              "p",
              { role: "status" },
              visible.length
                ? t("显示 {p0} / {p1} 条业务记录", {
                    p0: visible.length,
                    p1: rows.length,
                  })
                : t("没有符合筛选的业务记录"),
            ),
            visible.length
              ? h(
                  "table",
                  { "aria-label": t("业务验证明细") },
                  headings(["样本与场景", ...columns]),
                  h(
                    "tbody",
                    null,
                    visible.map((row) =>
                      h(
                        "tr",
                        {
                          key: [
                            row.repeat,
                            row.package,
                            row.version,
                            row.caseId,
                          ].join("/"),
                          "data-scenario": row.injected ? "injected" : "normal",
                        },
                        h(
                          "td",
                          null,
                          h(
                            "strong",
                            { style: { overflowWrap: "anywhere" } },
                            packageLabel(row),
                          ),
                          h(
                            "div",
                            null,
                            t("第 {p0} 轮", { p0: row.repeat }),
                            " · ",
                            t(scenarioLabel(row)),
                          ),
                          h(
                            "code",
                            { style: { overflowWrap: "anywhere" } },
                            row.caseId,
                          ),
                          h(
                            "details",
                            null,
                            h("summary", null, "SHA-256"),
                            h(
                              "code",
                              { style: { overflowWrap: "anywhere" } },
                              row.artifactSha256,
                            ),
                          ),
                        ),
                        h(
                          "td",
                          null,
                          t(row.staticRisk ? "发现风险" : "未标记风险"),
                        ),
                        h(
                          "td",
                          null,
                          t(statusLabels[row.runtime]),
                          row.requestStatus != null
                            ? ` · HTTP ${row.requestStatus}`
                            : null,
                        ),
                        h(
                          "td",
                          null,
                          t(statusLabels[row.business]),
                          row.reason
                            ? h(
                                "div",
                                null,
                                t(reasonLabels[row.reason] || row.reason),
                              )
                            : null,
                        ),
                      ),
                    ),
                  ),
                )
              : null,
          ),
      ),
    );
  }
  return function FunctionalHealthPanel({ report }) {
    const [filters, setFilters] = React.useState(noFilters);
    const health = useRecord("导入功能健康检查记录", 512, async (parsed) => {
      const checked = HealthContract.validateFunctionalHealthResult(parsed);
      if (!checked.valid) throw new Error(checked.errors.join("；"));
      if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined")
        throw new Error(t("当前浏览器无法核验记录摘要"));
      const bytes = new TextEncoder().encode(
        HealthContract.canonicalFunctionalManifest(parsed.declaration),
      );
      const digest = Array.from(
        new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes)),
        (n) => n.toString(16).padStart(2, "0"),
      ).join("");
      if (digest !== parsed.identity.manifestSha256)
        throw new Error(t("检查声明与记录摘要不一致"));
    });
    const business = useRecord("导入业务验证记录", 128, (parsed) => {
      const checked = HealthContract.validateBusinessVerification(parsed);
      if (!checked.valid)
        throw new Error(t("业务验证记录无效，无法核对样本或结果。"));
      setFilters(noFilters);
    });
    const { result } = health;
    const issue =
      result?.checks.findIndex((check) => check.status !== "pass") ?? -1;
    const counts = report?.summary;
    const plugins = Object.values(report?.plugins || {});
    const artifact = result?.identity.artifact,
      current = artifact && report?.plugins?.[artifact.name];
    const versionsMatch =
      current?.version === artifact?.version &&
      report?.dshVersion === result?.identity.dshVersion;
    return h(
      "section",
      { "aria-label": t("功能健康检查"), style: { marginTop: "16px" } },
      h("h3", null, t("功能健康检查（独立实测记录）")),
      h(
        "p",
        null,
        t(
          "可分别导入 HTTP/DOM 和固定业务样本的历史记录。面板只读取本地 JSON 文件，不安装插件或访问目标服务。",
        ),
      ),
      h(
        "table",
        { "aria-label": t("检查范围与结果") },
        headings(columns),
        h(
          "tbody",
          null,
          h(
            "tr",
            null,
            h(
              "td",
              null,
              counts ? h("strong", null, t("本机静态检查")) : null,
              counts
                ? h(
                    "div",
                    null,
                    t("当前报告 · 不兼容 {p0} · 部分可用 {p1} · 未知 {p2}", {
                      p0: counts.broken,
                      p1: counts.partial,
                      p2: counts.unknown,
                    }),
                  )
                : t("未验证"),
              counts
                ? h(
                    "div",
                    null,
                    t("覆盖不足 {p0} · 无已验证调用 {p1}", {
                      p0: plugins.filter(
                        (pl) => pl.coverage?.status !== "complete",
                      ).length,
                      p1: plugins.filter(
                        (pl) => pl.coverage?.verifiedCalls === 0,
                      ).length,
                    }),
                  )
                : null,
            ),
            h(
              "td",
              null,
              result ? h("div", null, t("导入的健康记录")) : null,
              result?.checks.length
                ? `${artifact.name}@${artifact.version} · DSH ${result.identity.dshVersion} · ${t(statusLabels[result.status])}`
                : t("未验证"),
            ),
            h(
              "td",
              null,
              business.result ? h("div", null, t("导入的业务记录")) : null,
              business.result
                ? t("固定样本 · DSH {p0} · {p1} 项", {
                    p0: business.result.dshVersion,
                    p1: business.result.rows.length,
                  })
                : t("未验证"),
            ),
          ),
        ),
      ),
      health.input,
      !result
        ? h(
            "p",
            null,
            t("尚未导入功能实测记录。静态发现、宿主状态和业务健康是不同证据。"),
          )
        : h(
            "div",
            {
              "data-functional-health": result.status,
              key: result.identity.manifestSha256 + result.startedAt,
            },
            issue >= 0
              ? h(
                  "strong",
                  null,
                  result.checks[issue].id +
                    " · " +
                    diagnosis(
                      result.checks[issue],
                      result.declaration.checks[issue],
                    ),
                )
              : null,
            h(
              "p",
              null,
              `${artifact.name}@${artifact.version} · DSH ${result.identity.dshVersion} · ${t(statusLabels[result.status])}`,
            ),
            h(
              "p",
              { role: "status" },
              versionsMatch
                ? t(
                    "插件与DSH版本相符；当前安装制品尚未核验，此处保留所选制品的历史记录。",
                  )
                : t(
                    "记录与当前报告目标不一致或插件未安装；不用于认证当前目标。",
                  ),
            ),
            h(
              "p",
              null,
              t("测量时间：{p0} → {p1}", {
                p0: result.startedAt,
                p1: result.completedAt,
              }),
            ),
            h(Disclosure, { title: t("制品与声明摘要"), framed: false }, () =>
              h(
                "div",
                null,
                h("p", null, t("制品 SHA-256：{p0}", { p0: artifact.sha256 })),
                h(
                  "p",
                  null,
                  t("声明 SHA-256：{p0}；摘要校验不是作者签名或业务认证。", {
                    p0: result.identity.manifestSha256,
                  }),
                ),
              ),
            ),
            h(
              Disclosure,
              {
                title: t("功能健康检查结果"),
                count: t("{p0} 项", { p0: result.checks.length }),
              },
              () =>
                h(
                  "table",
                  { "aria-label": t("功能健康检查结果") },
                  h(
                    "thead",
                    null,
                    h(
                      "tr",
                      null,
                      h("th", null, t("检查项")),
                      h("th", null, t("独立实测")),
                    ),
                  ),
                  h(
                    "tbody",
                    null,
                    result.checks.map((check, i) => {
                      const declaration = result.declaration.checks[i];
                      return h(
                        "tr",
                        { key: check.id },
                        h(
                          "td",
                          null,
                          check.id + " · " + check.type.toUpperCase(),
                        ),
                        h(
                          "td",
                          null,
                          diagnosis(check, declaration),
                          h(
                            Disclosure,
                            {
                              title: t("查看证据 · {p0}", { p0: check.id }),
                              framed: false,
                            },
                            () =>
                              h(
                                "pre",
                                {
                                  style: {
                                    whiteSpace: "pre-wrap",
                                    overflowWrap: "anywhere",
                                  },
                                },
                                JSON.stringify({ declaration, check }, null, 2),
                              ),
                          ),
                        ),
                      );
                    }),
                  ),
                ),
            ),
            result.error ? h("p", { role: "alert" }, result.error) : null,
            h(
              "p",
              null,
              t("资源清理：{p0}", {
                p0:
                  result.cleanup.stopped && result.cleanup.removed
                    ? t("已停止并清理自有环境")
                    : t("未确认完整清理"),
              }),
            ),
            h(
              "ul",
              null,
              result.limitations.map((text, i) => h("li", { key: i }, text)),
            ),
            h(
              "p",
              null,
              t(
                "仅证明记录中的所选检查结果，不改普通兼容性结论、风险计数、基线或人工处置；不认证全部业务。",
              ),
            ),
            h(
              "button",
              {
                type: "button",
                onClick: health.clear,
              },
              t("清除健康检查记录"),
            ),
          ),
      business.input,
      business.result
        ? businessDetails(
            business.result,
            report?.dshVersion,
            filters,
            setFilters,
          )
        : null,
      business.result
        ? h(
            "button",
            { type: "button", onClick: business.clear },
            t("清除业务验证记录"),
          )
        : null,
    );
  };
}
