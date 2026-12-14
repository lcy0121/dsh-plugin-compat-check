# 开发计划与维护约定

当前版本为**0.2.7**，以 `lib/version.mjs` 为准。本文维护产品契约与待办。操作见[指南](guide.md)，验收流程见[维护指南](maintaining.md)，带日期的证据见[docs/current-state.json](current-state.json)。

## 1. 项目定位与交付状态

本工具检查已安装的 DSH 插件，报告源码位置、判断依据与覆盖限制。0.2.7 已修复超大源码导致整个兼容性页报错的问题。[npm 插件](https://www.npmjs.com/package/dsh-plugin-compat-check)与 [GitHub Releases](https://github.com/lcy0121/dsh-plugin-compat-check/releases) 提供发行入口。

npm交付面板、详情/角标、`compat_check`、skill和内核，无CLI bin、不支持npx。CLI、安装检查、批量、作者CI和健康执行器从仓库工作区运行；源码安装须[构建完整tgz](../plugin/README.md#从源码构建安装)。

## 2. 现行判定与集成契约

### 2.1 证据与分析边界

AST 按 host/client/shared 保留真实位置，按宿主规则解析入口。动态、变异、遮蔽、逃逸、异步或超限时保守推断或弃权。能力守卫须控制实际调用。静态分析不执行目标、保存 prompt 或遍历任意服务。详见[语义](guide.md#参数与生命周期语义)及[提取](maintaining.md#提取器与探针维护)。

已登记[0.2.2-rc.5](../rules/dsh-0.2.2-rc.5-review.json)，宿主109服务/640方法、客户端8/46，保留旧目录。0.2.2-rc.4用于独立来源差分。语义边界和实机回执见[维护指南](maintaining.md#026rc5适配)。

历史目录修正及推理槽位 `rawText`、`text` 的使用见[来源记录](../rules/dsh-0.2.1-rc.5-review.json)和[语义指南](guide.md#参数与生命周期语义)。

### 2.2 结论、影响与基线

certainty与impactBasis独立；ok且无已验证调用标vacuous，保留coverage。未观测不等于缺失，provide只是候选；必需inject须同目标合格absent才推断激活障碍，启用且可靠映射的FAILED/PENDING才构成相应fatal实测发现。采样不执行getter或保存属性值，超限保留未知；精确豁免不放行非法字段。

[基线schema2](../lib/baseline.mjs)按目标及判定身份隔离，锁内比较、原子写入；失败、不完整、取消或卸载不推进。身份不相容中性显示，证据减弱不称修复，坏/旧原件保留。[锁恢复](guide.md#本地状态锁恢复)须显式确认并证明持有者退出。

### 2.3 报告结构与兼容策略

[报告schema1](../lib/contracts.mjs)：CLI kind=`plugin-compat-check/result`，HTTP kind=`plugin-compat-check/report`；tool保留summary/text及report/baseline/cache。不兼容变更升schema，普通退出码为**0未发现冲突、1部分可用或未知、2不兼容、3工具/输入错误**。

缓存按目标/输入/观测身份隔离，有界single-flight及worker队列；失效结果不得发布或写基线，刷新失败保留旧成功及错误。提取与计算受独立worker监督，返回后重核身份再提交；单文件超限保留部分报告，整轮硬上限耗尽则报工具错误。[资源预算](guide.md#日常检查与源码交付)集中维护。

筛选/分页保留完整导出。issue-report不读写基线，终端转义低信任字段；报告须预览后手动分享。

### 2.4 DSH接入要点

三槽位为`settings.plugins.tab`、`plugins.detail.section / .badge`；无可靠身份不作包级判断。客户端用ModuleLoader id/factory，tool required为顶层数组，skill经provider注册。界面入口见[README](../README.md#界面各板块怎么用)，UI真源/组件来源见[维护指南](maintaining.md#维护入口与语法覆盖)。

主结果按依赖、处置、预检展开，辅助区默认收起，明细每页50项。三语只译固定模板。共享可见性轮询取消隐藏任务并丢弃迟到结果。

[HTTP](guide.md#本地http边界)先核本地/完整同源和请求标记，再调用宿主connection.requestRejection；未认证401、鉴权不可用503，拒绝早于计算/写入。私有profile不是OS沙箱，只认证登记的精确版本/目录；[新目录](maintaining.md#api目录候选审查)须另审另验。

### 2.5 有限静态批量契约

[批量](guide.md#升级预检与有限批量)只扫1–16项固定版本/摘要的第三方本地包，不下载/执行，不借probe、豁免或基线。拒绝链接/特殊文件/官方包，保留全部发现与诊断；总码先3再最重0/1/2，previous须重扫且身份相容。手动Action只扫固定合成样本。

### 2.6 真实故障回归与呈现

[固定回归](maintaining.md#真实插件回归)锁定精确DSH/目录、五个制品及24项期望，先封存预测，再取独立HTTP/DOM/磁盘真值，核身份/时序/清理。静态/service-only、自然/受控、FP/FN及驱动错误分列；绿色只表示期望重现，不是全部业务通过或生态准确率。hash不是签名，不猜替代API或修复版本。

### 2.7 升级前静态预检契约

`runUpgradePreview`仅支持精确**0.2.0-rc.2、0.2.1-rc.2、0.2.1-rc.3、0.2.1-rc.5、0.2.2-rc.1、0.2.2-rc.2、0.2.2-rc.3、0.2.2-rc.5**，其余读输入前退出3。对同组私有字节分别判定，捕获/分析/清理受监督，清理失败不成功；不安装/升级/执行宿主，不借运行时、豁免、普通缓存或基线。

[预检schema1](../lib/upgrade-contract.mjs)：**0/1/2为无/非致命/致命新增或变重风险，3为无法预检**；旧风险及coverage/vacuous保留。CLI给nm/当前版本/upgrade-to，agent当前版本取宿主；返回upgradePreview，普通report为null。输入/目标/身份变化撤销旧比较，过时响应丢弃；[参数与预算](guide.md#升级预检与有限批量)统一维护。

### 2.8 健康检查、人工处置与历史

[健康执行器](guide.md#可选功能健康检查)默认review，授权run才验真/安装制品并启动自有DSH/Chrome；只接受有预算的同源GET/只读DOM，不接作者脚本或账户/模型配置。面板仅导入历史JSON，不认证当前制品。[依赖图](guide.md#依赖关系与潜在影响)仅表示候选与潜在路径。

[人工处置](guide.md#发现的人工处置)绑定源码/目标/判定身份，不隐藏风险或改基线/豁免；保存须当前令牌，锁内重读并原子替换，陈旧草稿可复制/放弃，坏原件保留。[归档/历史](guide.md#人工处置归档与本地历史报告)须显式操作及完整备份；恢复只供参考，身份不相容中性显示，证据减弱不称修复，满额先导出再删除。

### 2.9 插件作者CI

默认矩阵包含`0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`，只读同一构建包；默认阻断发现、未知、覆盖不足及vacuous。显式策略不放行工具错误，new须已审查且身份相容的JSON。各格式保留完整证据，超限失败；策略码与内核码分开，0仅表示满足策略。参数、预算及工作流统一见[作者流程](author-ci.md)。

## 3. 开发与文档维护约定

先复现再修，保留正反例，不重建快照求绿；`test/__baseline-versions.json`判据变更单独审查/提交。默认测试用只读profile副本，真实执行只清自有目录/PID组，账户/模型/外部写入分别授权。§6仅列待办，完成能力归入相应文档，历史细节留Git。移除运行文件前确认职责已替代，保留许可证和有效夹具。

## 4. 验收范围

0.2.7 已发布至 [npm](https://www.npmjs.com/package/dsh-plugin-compat-check/v/0.2.7) 和 [GitHub](https://github.com/lcy0121/dsh-plugin-compat-check/releases/tag/v0.2.7)，标签 `v0.2.7` 指向 `6641934`。开发分支、main 和标签各 12 项 CI 全部通过。两端公开下载的安装包与 macOS/Linux 验收归档逐字节一致，已在临时 DSH 0.2.2-rc.5 profile 中按固定版本安装并取得运行时观测。[发行回执](https://github.com/lcy0121/dsh-plugin-compat-check/releases/download/v0.2.7/RELEASE-VERIFICATION.json)

28 插件样本可查看跳过文件的路径、实际大小和上限，部分报告命中缓存并保留上次基线。Windows 实机仍待验收。[验收记录](current-state.json) · [操作指南](guide.md#日常检查与源码交付)

## 5. 验证入口

运行`npm test`、`npm run check`和`node plugin/scripts/prepublish-check.mjs`；发布前门禁不发布。成功TAP交给update-current-state更新计数。meta-check只读核对实际GitHub/npm，取数失败不算通过；[发布核对顺序](maintaining.md#同一制品发布核对)集中维护。

## 6. 后续工作

这里只列未完成事项。

1. **P0：0.2.8 优先适配 DSH 0.3.0-rc.2，审查双端 API 目录。** 以 `0.2.2-rc.5` 为基准，逐版比对 `0.2.3-alpha.1` 至 `0.2.3-alpha.4`、`0.3.0-alpha.1`、[rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)、[rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2)。五个 Alpha 和 rc.1 先用于定位变更，纳入支持范围须分别验收。固定源码、npm 包和 Desktop `app.asar` 摘要，按版本处理[宿主目录迁移](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.2.3-alpha.2/cordis-inspect-providers-host-runner/guide.zh.md)（`dsh-tool-cordis` → `dsh-cordis-host-runner`），同步提取器和离线审查。逐项核对双端签名，补齐 `@Remote` 与方法间有注释时漏提取的 `execHostOption.state`、`forgePanel.reviewRefresh` 等方法并加回归测试。
2. **P0：恢复新版插件页的兼容性入口。** 在新版侧栏「插件」接入 [`plugins.tab`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/packages/client/ui-plugin-manager/src/client/slot-contract.ts#L154)，旧版保留 `settings.plugins.tab`，同一宿主只显示一个入口。核对详情区和角标收到的 `bundle`、`row`、`item`，仅对能确认包名的条目显示结论。用宿主 React 19 验证动态加载、样式挂载、脚本与样式隔离、三语、窄屏和进度提示，同步界面验收脚本及四份 README 的快速开始。
3. **P0：适配本地 HTTP 鉴权。** 新版按[路由契约](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/packages/host/webserver/src/index.ts#L635-L643)启用强制鉴权，校验处理器第三个参数 `peer` 有效且身份为 `owner`，旧版保留 `connection.requestRejection`。保留本机回环、完整同源和请求标记检查。对报告及元数据、升级预检、人工处置和历史，验证 Desktop 与 Web 合法请求不再误返 503，远程、跨源、凭据失效或鉴权不可用时按原因返回 401/403/503，拒绝请求不触发计算或写盘。
4. **P0：迁移 Native/PTC 工具验收。** 按[工具注册表迁移指南](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.2.3-alpha.2/tool-registry-roots/guide.zh.md)更新探针和调用脚本，新版取消对 `selectExecutor`、`resolve` 等旧接口的依赖，用 `ToolStep.capture` 获取当步声明，交给 `tools.execute` 执行。验证 `compat_check` 经 Native 直接调用、经 PTC 的 `run_code` 间接调用，两条路径均覆盖普通检查、升级预检、参数校验、结构化错误、取消及卸载，并复验 skill 的注册与发现。
5. **P0：按宿主实际加载的包判断插件状态。** 按桌面包内的 `@deepseek-ai/cordis` 4.2.0 和 Loader/Include 1.2.0 复核 YAML、patch、注入、事件聚合报错和热重载。按[同名包选择规则](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.2.3-alpha.2/bundle-row-package-selection/guide.zh.md)覆盖多个 bundle 声明依赖、可选依赖与 profile 回退，核对静态扫描、loader 和管理页的版本及路径。用升级至 rc.2 时[旧 CUA 组合包迁移](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.3.0-rc.1/cua-bundle-retired/guide.zh.md)前后的 profile 做回归，无法确定归属时只报覆盖限制。
6. **P0：按精确版本补充迁移规则。** 审查 Agent 创建与恢复改用 `ctx.agents`、会话数据与投影拆分、`ctx.deepseekAuth`、工具注册及旧槽位调用。为 `agent-loop.agents` 补两组用例，验证 [rc.1 拒绝旧配置](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/packages/core/agent-loop/src/index.ts#L180-L183)，[rc.2 忽略旧配置](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/packages/core/agent-loop/src/index.ts#L164-L208)且不再据此创建 Agent。用跨版本正反例区分接口移除、弃用和行为变化，仅对可定位的调用或配置给出迁移提示，证据不足时保留未知。
7. **P0：扩展宿主与作者 CI 矩阵。** 自 `0.2.3-alpha.2` 起按[运行时要求](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.zh.md)校验宿主实际使用的 Node.js（`^24.22.3 || >=26.13.1`），更新 Linux 验收环境并保留 Node 22 静态检查和旧宿主门禁。登记 `0.3.0-rc.2` 后默认矩阵将从 8 版增至 9 版，超过现有上限。用密集样本测定版本、时间和输出预算，验证默认与显式矩阵、JSON/SARIF/JUnit/HTML、旧报告回放和超限失败。
8. **P0：完成 0.2.8 精确版本登记与同一制品验收。** 为 rc.2 单独固定真实插件回归预期，先在独立 profile 验收候选版本。来源、语义和实机审查通过后登记精确目录与语义基线，同步预检、文档和样例。用[同一 tgz](maintaining.md#同一制品发布核对)在 macOS Desktop 和 macOS/Linux npm 宿主复验安装、启停、升级回滚与清理。验证普通检查命中、`0.2.2-rc.5` 与 `0.3.0-rc.2` 双向预检，以及未登记版本的回退提示与预检退出码 3。记录误报漏报、超大文件部分报告、缓存和基线保护结果。
9. **P1：继续交互评测与小规模真实用户试用。** 复核定位、字体、展开、主题/窄容器及误读、失败、误报与操作耗时；联系、收集、公开分别授权，不默认遥测。
10. **P2：等待上游修复与发行入口更新。** dshmarket 1.84.1 已发行，#928 已关闭，恢复失败原因的展示转由 #984 跟进。待在 Desktop 连续重启两次验证恢复，并走通手动移除再安装。#1047 虽已关闭，普通新装在两次版本查询均失败时仍待复验告警。1024 #22 仍开放，待商店列出 npm 入口后验证全新安装。对外反馈另行授权。[11 月 25 日核验记录](upstream-verification.md#2026-11-25入口复查)
11. **P2：Windows真实验收（依环境条件暂缓）。** 优先补本仓库issue #7–#10的Windows10 / DSH rc.5同一制品现场验证，记录版本、路径、启动方式及修复前后结果；同时验证安装、回收、权限、打包/诊断和自有资源清理。路径模拟及其它平台不替代实机结果，环境具备前保持未验收。
