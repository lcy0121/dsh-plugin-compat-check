import { createWorkflowUI } from "./workflow-ui.mjs";

/** Dependency graph view for the bundled client and standalone consumers. */
export function createDependencyPanel(React, GraphContract = {}, UI = {}) {
  const explain = UI.evidenceNote || ((value) => value);
  const { h, t, Disclosure } = createWorkflowUI(React, UI);
  const requirement = {
    required: "必需",
    optional: "可选 / 软读取",
    subcontext: "子作用域",
    unknown: "必需性未知",
  };
  const pageSize = 50;
  // Keep source references, and only format the page the user opens.
  const rowsOf = (input, project) => ({
    length: input.length,
    page: (offset, size) => input.slice(offset, offset + size).map(project),
  });
  function PagedTable({ caption, headers, rows }) {
    const [requested, setPage] = React.useState(0);
    const page = Math.min(
      requested,
      Math.max(0, Math.ceil(rows.length / pageSize) - 1),
    );
    const compute = () => rows.page(page * pageSize, pageSize);
    const visible = React.useMemo
      ? React.useMemo(compute, [rows, page, UI.locale?.()])
      : compute();
    return h(
      "div",
      null,
      h(
        "table",
        { "aria-label": caption, className: "compat-relation-table" },
        h(
          "caption",
          null,
          t("{p0} · {p1} 项", { p0: caption, p1: rows.length }),
        ),
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            ...headers.map((label, i) =>
              h("th", { key: i, scope: "col" }, label),
            ),
          ),
        ),
        h(
          "tbody",
          null,
          ...visible.map((row, i) =>
            h(
              "tr",
              { key: page * pageSize + i },
              ...row.map((cell, j) => h("td", { key: j }, cell)),
            ),
          ),
        ),
      ),
      rows.length > pageSize
        ? UI.Pager
          ? h(UI.Pager, {
              page,
              total: rows.length,
              pageSize,
              onPageChange: setPage,
              label: caption,
            })
          : h(
              "nav",
              { "aria-label": t("{p0}分页", { p0: caption }) },
              h(
                "span",
                null,
                t("第 {p0} / {p1} 页", {
                  p0: page + 1,
                  p1: Math.ceil(rows.length / pageSize),
                }),
              ),
              h(
                "button",
                {
                  type: "button",
                  "aria-label": t("上一页{p0}", { p0: caption }),
                  disabled: page === 0,
                  onClick: () => setPage(page - 1),
                },
                t("上一页"),
              ),
              h(
                "button",
                {
                  type: "button",
                  "aria-label": t("下一页{p0}", { p0: caption }),
                  disabled: (page + 1) * pageSize >= rows.length,
                  onClick: () => setPage(page + 1),
                },
                t("下一页"),
              ),
            )
        : null,
    );
  }
  const table = (id, caption, headers, rows) =>
    h(
      Disclosure,
      {
        key: id,
        title: caption,
        count: t("{p0} 项", { p0: rows.length }),
      },
      () => h(PagedTable, { caption, headers, rows }),
    );
  return function DependencyPanel({ graph } = {}) {
    if (graph === undefined || graph === null)
      return h(
        "section",
        {
          "aria-label": t("依赖关系与潜在影响"),
          className: "compat-dependency-panel",
        },
        h("h3", null, t("依赖关系与潜在影响")),
        h("p", null, t("本报告未提供依赖关系视图；请重新体检。")),
      );
    let valid = false;
    try {
      valid =
        typeof GraphContract.validateDependencyGraph === "function" &&
        GraphContract.validateDependencyGraph(graph);
    } catch {}
    if (!valid)
      return h(
        "section",
        {
          "aria-label": t("依赖关系与潜在影响"),
          className: "compat-dependency-panel",
        },
        h("h3", null, t("依赖关系与潜在影响")),
        h(
          "p",
          { role: "status" },
          t(
            "依赖关系视图不可用：扩展数据格式或引用无效，请重新体检。兼容结论仍按原始证据显示。",
          ),
        ),
      );
    const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const name = (id) => nodes.get(id)?.name || id;
    const entries = (node) =>
      node.entries.length
        ? node.entries
            .map(
              (row) =>
                `${row.id || t("未命名条目")}: ${row.disabled ? t("disabled / 已禁用") : row.state}`,
            )
            .join("；")
        : t("unknown / 未提供 loader 条目");
    const candidates = new Map(),
      consumers = new Map();
    for (const edge of graph.edges) {
      const map =
        edge.kind === "candidate-provider"
          ? candidates
          : edge.kind === "dependency"
            ? consumers
            : null;
      if (map) {
        if (!map.has(edge.to)) map.set(edge.to, []);
        map.get(edge.to).push(edge);
      }
    }
    const candidateLabel = (edge) =>
      `${name(edge.from)} [${edge.side}; ${entries(nodes.get(edge.from))}]${edge.side === "unknown" ? t("（端未知；不参与传播推导）") : ""}`;
    const source = (edge) =>
      edge.source?.file
        ? `${edge.source.file}${edge.source.line === null ? "" : ":" + edge.source.line}`
        : t("来源位置未知");
    const relationshipRows = rowsOf(
      graph.edges.filter((edge) => edge.kind === "dependency"),
      (edge) => {
        const known = candidates.get(edge.to) || [];
        const unknown =
          candidates.get(
            JSON.stringify(["service", "unknown", edge.service]),
          ) || [];
        const choices = [...known, ...(edge.side === "unknown" ? [] : unknown)];
        return [
          name(edge.from),
          edge.service,
          edge.side,
          t(requirement[edge.requirement]),
          choices.length
            ? choices.map(candidateLabel).join("；")
            : t("未找到可定位的候选提供者（不等于宿主缺失）"),
          source(edge),
        ];
      },
    );
    const providerRows = rowsOf(
      graph.edges.filter((edge) => edge.kind === "candidate-provider"),
      (edge) => [
        candidateLabel(edge),
        edge.service,
        edge.side,
        (consumers.get(edge.to) || [])
          .map((c) => `${name(c.from)}（${t(requirement[c.requirement])}）`)
          .join("；") || t("没有同端消费者证据"),
        source(edge),
      ],
    );
    const packageRows = rowsOf(
      graph.edges.filter((edge) => edge.kind === "client-package-inject"),
      (edge) => [
        name(edge.from),
        name(edge.to),
        t("client 包级 inject；不作为 host 服务关系或传播依据"),
      ],
    );
    const edgeMap = new Map(graph.edges.map((edge) => [edge.id, edge]));
    const pathLabel = (origin, path) => {
      const parts = [name(origin)];
      for (let i = 0; i < path.length; i += 2) {
        const provider = edgeMap.get(path[i]),
          consumer = edgeMap.get(path[i + 1]);
        parts.push(
          `${provider.service} [${provider.side}]`,
          `${name(consumer.from)}（${t(requirement[consumer.requirement])}）`,
        );
      }
      return parts.join(" → ");
    };
    const impactRows = {
      length: graph.impacts.reduce(
        (count, impact) => count + impact.affected.length,
        0,
      ),
      page(offset, size) {
        const rows = [];
        let skipped = 0;
        for (const impact of graph.impacts) {
          if (skipped + impact.affected.length <= offset) {
            skipped += impact.affected.length;
            continue;
          }
          for (const row of impact.affected.slice(
            Math.max(0, offset - skipped),
            Math.max(0, offset - skipped) + size - rows.length,
          )) {
            rows.push([
              name(impact.plugin),
              name(row.plugin),
              row.side,
              t("潜在影响；非实测故障"),
              pathLabel(impact.plugin, row.path),
            ]);
          }
          if (rows.length >= size) break;
          skipped += impact.affected.length;
        }
        return rows;
      },
    };
    const cycleRows = rowsOf(graph.cycles, (cycle) => [
      cycle.side,
      pathLabel(cycle.plugins[0], cycle.path),
      t("潜在声明环；不据此认定挂起或失败"),
    ]);
    return h(
      "section",
      {
        "aria-label": t("依赖关系与潜在影响"),
        className: "compat-dependency-panel",
      },
      h("h3", null, t("依赖关系与潜在影响")),
      ...graph.notes.map((note, i) =>
        h("p", { key: `note:${i}` }, explain(note)),
      ),
      h(
        "p",
        null,
        t("关系覆盖：{p0}{p1}。节点 {p2}，关系 {p3}。", {
          p0:
            graph.coverage.status === "complete"
              ? t("已覆盖本次提取输入（不等于运行时完整）")
              : t("有限"),
          p1: graph.coverage.truncated
            ? t("；已截断，不能当作全量关系或全量受影响者")
            : "",
          p2: graph.nodes.length,
          p3: graph.edges.length,
        }),
      ),
      ...graph.coverage.reasons.map((reason, i) =>
        h(
          "p",
          { key: `reason:${i}`, role: "note" },
          t("覆盖限制：{p0}", { p0: explain(reason) }),
        ),
      ),
      table(
        "loaders",
        t("插件及 loader 条目"),
        [
          t("插件"),
          t("宿主条目状态（不代表服务状态）"),
          t("Context 名称线索（非子作用域证明）"),
        ],
        rowsOf(
          graph.nodes.filter((node) => node.kind === "plugin"),
          (node) => [
            node.name,
            entries(node),
            node.subContexts
              .filter((context) => context.names.length)
              .map(
                (context) =>
                  `${context.file || t("位置未知")}: ${context.names.join(", ")}`,
              )
              .join("；") || t("未提取到命名线索"),
          ],
        ),
      ),
      relationshipRows.length
        ? table(
            "services",
            t("服务依赖及候选提供者"),
            [
              t("消费者"),
              t("服务"),
              t("端"),
              t("依赖方式"),
              t("候选提供者 / loader 状态"),
              t("依赖来源"),
            ],
            relationshipRows,
          )
        : h("p", null, t("本次未提取到服务依赖；不等于没有运行时依赖。")),
      providerRows.length
        ? table(
            "providers",
            t("提供声明（仅候选）"),
            [
              t("候选插件 / loader 状态"),
              t("服务"),
              t("端"),
              t("同端潜在消费者"),
              t("提供来源"),
            ],
            providerRows,
          )
        : null,
      packageRows.length
        ? table(
            "packages",
            t("客户端包依赖"),
            [t("消费者"), t("客户端包"), t("语义")],
            packageRows,
          )
        : null,
      impactRows.length
        ? table(
            "impacts",
            t("潜在受影响插件及关系路径"),
            [
              t("候选起点"),
              t("潜在受影响者"),
              t("端"),
              t("证据边界"),
              t("路径"),
            ],
            impactRows,
          )
        : h("p", null, t("未枚举到可证明同端的传播路径；不等于没有潜在影响。")),
      cycleRows.length
        ? table(
            "cycles",
            t("潜在声明环"),
            [t("端"), t("关系路径"), t("说明")],
            cycleRows,
          )
        : h("p", null, t("本次覆盖内未枚举到声明环。")),
      h(
        "p",
        null,
        t("预算：节点 {p0}；关系 {p1}；传播遍历及路径 {p2}；输入条目 {p3}。", {
          p0: graph.coverage.limits.nodes,
          p1: graph.coverage.limits.edges,
          p2: graph.coverage.limits.traversal,
          p3: graph.coverage.limits.items,
        }),
      ),
    );
  };
}
