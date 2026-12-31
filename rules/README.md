# 规则、目录与证据

**0.2.11** 按插件实际使用的服务、方法和目标 DSH 版本判断风险。[维护指南](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/maintaining.md#api目录候选审查) · [验收范围](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/current-state.json)

## 选择目录

普通检查优先使用显式目录。否则从 `lib/contracts.mjs` 的 `CATALOG_REFERENCES` 选不高于目标的最新目录。目标缺失、无效或过旧时参考 0.2.0-rc.2。回退与自定义目录均未经认证。升级预检的两端都须精确匹配已登记的十四版之一，未登记版本退出码为 3。

| 文件 | 用途 |
|---|---|
| `dsh-api-catalog.json`、`dsh-api-catalog-<版本>.json` | 前者固定 0.2.0-rc.2，后者按版本记录宿主和客户端 API |
| `dsh-<版本>-review.json`、`dsh-<版本>-semantics-review.json` | 核对源码、签名、参数及行为变化。目录和语义基线分别审查 |
| `severity.json` | `services` 指定方法严重度、影响和端侧，`apiSemantics` 限定参数、弃用及生命周期规则 |
| `usage-inventory.json` | 2026-10-15 的 desktop 部分样本，DSH 0.2.0-rc.2。仅供回溯 |

[0.4.0-rc.2](dsh-0.4.0-rc.2-review.json) 与 [rc.1](dsh-0.4.0-rc.1-review.json) 的 API 签名一致，宿主 146 个服务、882 个方法，客户端 8 个服务、46 个方法。关联服务按冒号分组，例如 `ctx.forge.review.read` 对应 `forge:review.read`。旧点号键仅提示迁移；已移除的 `timer` 需要改为 `std:timer`。静态迁移风险不等同于实测失败。

DSH 0.3.0 的 [rc.3](dsh-0.3.0-rc.3-review.json)、[rc.4](dsh-0.3.0-rc.4-review.json)、[rc.5](dsh-0.3.0-rc.5-review.json) 目录均含宿主 139 个服务、843 个方法名，客户端 8 个服务、46 个方法名。rc.3 相比 rc.2 新增 `appCastOverlays.register`、`userQuestions.holdTimeout` 和 `userQuestions.watchTimeout`。

同名方法也可能改变参数。例如 rc.3 的 `userQuestions.askTimed` 要求单独传入超时值，请求对象不再接收 `wait` 或 `timeoutMs`，详见[语义审查](dsh-0.3.0-rc.3-semantics-review.json)。旧 `agent-loop.agents` 在 0.3.0-rc.1 被拒，在 rc.2 被忽略。rc.1 仅供差异分析。

## 解读风险

| 证据 | 处理 |
|---|---|
| 启用、可靠归属且状态为 FAILED/PENDING 的条目 | `fatal`，状态影响为实测。禁用、加载中或归属不明时不适用 |
| 必需注入项经合格同目标观测确认缺失 | 可推断激活障碍。目录缺项或未采样不能证明缺失 |
| 其他服务或方法有充分缺失证据 | 依据方法规则或默认值判 `feature-dead` 或 `degraded`，通常为推断 |
| 声明冲突、非法字段或可证明的参数类型与枚举错误 | 非致命静态风险。未知参数不判，弃用和生命周期提示只作说明 |
| 访问器未知、动态引用、读取失败或超限 | 保留覆盖限制，单文件超限时给出路径、大小与上限 |

`certainty` 表示发现的确定性，`impactBasis` 说明影响来自实测还是推断。弱 Context 或别名保留疑似。先匹配方法端侧，再回退服务端侧。客户端规则不可套用宿主同名方法。候选提供方不能推翻已观测的缺失，服务存在也须另核方法。影响未知时不猜测替代 API。

DSH 自 0.2.1-rc.1 优先读取 `engines.dsh`，缺失才回退官方 peer。更早版本保留旧策略。独立 `compatibility.json` 仅对精确匹配的插件与 DSH 版本豁免范围冲突，非法字段和 API 风险仍要报告。

## 审查与更新

先复核调用点、端侧、目标版本与真实描述符或官方源码，再改规则并补测试。方法降级须有回退依据。历史反例 `knownExtractionArtifacts` 不过滤当前调用。保留旧基线，按[真实业务回归](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/maintaining.md#真实插件回归)单独衡量静态预测与服务观测。

```sh
npm run check:catalogs
node tools/coverage.mjs --nm <目录> --dsh-version <精确版本> --json
node tools/coverage.mjs --nm <目录> --probe <同目标的现代探针报告> --write --json
```

按 host、client、shared 的 AST 调用点统计规则命中与默认影响。只用匹配的探针。写入须有合法精确版本，扫描不完整时默认拒写。审查诊断后确需保存部分样本，才同时使用 `--write` 与 `--allow-partial`。AST 摘要不能验证包签名。

`_coverageBasis` 描述早期取证方式。旧版覆盖率与未纳入的调用见 `39d9f1a:rules/README.md`。0.2.1-rc.5 补全装饰器等签名后，方法名由 291 增至 417。历史样本不代表当前生态。
