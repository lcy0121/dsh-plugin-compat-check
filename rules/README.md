# 规则与固定源码参考

规则与目录适用于**0.2.8**。审查步骤见[维护指南](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/maintaining.md#api目录候选审查)，验收范围见[current-state](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/current-state.json)。

## 文件与消费者

| 文件 | 用途 |
|---|---|
| severity.json | services下的方法严重度/影响与端侧约束；apiSemantics下的精确客户端参数、弃用和生命周期参考 |
| dsh-api-catalog.json / dsh-api-catalog-<版本>.json | 分别固定 0.2.0-rc.2 与后续登记版目录，精确集合以 `CATALOG_REFERENCES` 为准 |
| dsh-<版本>-review.json / dsh-<版本>-semantics-review.json | 各版固定来源、签名与语义证据。0.3.0-rc.2 宿主 138 个服务、840 个方法名，客户端 8 个服务、46 个方法名 |
| usage-inventory.json | 带日期、版本、profile和完整性标记的历史AST库存，不是当前覆盖率 |

普通检查从 `lib/contracts.mjs.CATALOG_REFERENCES` 选择不高于目标的最新目录，低于最旧版本或版本无效/缺失时用 0.2.0-rc.2，显式覆盖优先。升级预检仅接受九个登记精确版本。回退或自定义目录保留未认证提示。

## 判定与解释

| 证据 | 处理 |
|---|---|
| 可靠映射且启用的FAILED/PENDING loader | fatal、影响measured；禁用/LOADING/无法映射不冒充同一事实 |
| 必需inject及合格同目标观测明确absent | 可推断激活障碍；仅目录缺项或未采样不证明缺失；方法存在于目录也不证明运行时可调用 |
| 非硬依赖明确absent或有充分方法缺失证据 | 按方法规则/默认档给feature-dead或degraded，影响通常inferred |
| 声明范围冲突或非法字段 | degraded/推断；有效精确豁免仅消除范围冲突，不放行非法字段或证明业务通过 |
| 未采样、访问器未知、不可读或源码不完整 | 保留覆盖限制；普通检查逐文件记录超限路径、大小与上限 |
| 固定客户端参数类型/枚举不符 | 非致命静态风险；未知值弃权，弃用/生命周期提醒仅作覆盖说明 |

0.2.1-rc.5目录已补齐abstract/装饰器签名漏项，新增126项方法（291→417）；来源审查不等于运行时验收。方法自身layer优先、服务layer回退，客户端规则不能套宿主同名方法。提供方声明只是候选，不能掩盖明确absent；present服务上的方法缺失另判。certainty与impactBasis分别描述证据和影响，弱Context/别名保留suspected。没有语义依据的方法缺失明确“影响面未知”，不猜替代API或修复版本。

DSH 0.3.0-rc.2 单独登记了 Agent 生命周期、会话数据与投影、授权、工具注册和客户端槽位的迁移提示。动态参数或无法归属的包只记覆盖限制。`agent-loop.agents` 在 0.3.0-rc.1 被拒绝，rc.2 忽略该项。rc.1 仍未登记为精确目录。

DSH≥0.2.1-rc.1优先engines.dsh，缺失回退官方peer，旧目标保留旧策略。独立compatibility.json仅按插件/DSH精确版本豁免；非法字段和无效豁免保留风险/限制。

summary/basis/evidence/knownGoneIn/needsReview是解释与维护资料。knownExtractionArtifacts只保留历史反例，不自动过滤当前真实调用。degraded方法规则须有降级/回退依据；声明与静态参数风险的degraded不冒充实测回退。

## 更新与度量

先核对调用点、端侧、目标版本及真实描述符/官方源码，再改规则并加行为回归；不能仅凭目录变化新增严重度。新目录和语义基线分别审查，保留旧基线。

```sh
npm run check:catalogs
node tools/coverage.mjs --nm <目录> --dsh-version <精确版本> --json
node tools/coverage.mjs --nm <目录> --probe <同目标的现代probe> --write --json
# 仅审查diagnostics后才显式接受部分库存
node tools/coverage.mjs --nm <目录> --dsh-version <精确版本> --write --allow-partial --json
```

coverage按AST调用点分host/client/shared统计规则命中及默认影响；不借异profile探针。不完整扫描默认拒绝写库存，写入须合法精确DSH版本，坏版本不覆盖旧文件。文件树/AST摘要不是原子快照或包签名。

库存固定2026-10-15、DSH0.2.0-rc.2的desktop部分样本；旧复核/覆盖率见`39d9f1a:rules/README.md`及severity.json的reviewed/evidence，不代表当前生态。真实业务标签、静态/service-only预测和驱动错误独立计分，不据业务答案调严重度；[复现入口](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/maintaining.md#真实插件回归)。
