# 开发计划与维护约定

当前开发版本为**0.2.8**，以 `lib/version.mjs` 为准。操作见[指南](guide.md)，验收流程见[维护指南](maintaining.md)，带日期的验收证据见[docs/current-state.json](current-state.json)。

## 1. 项目定位与交付状态

本工具检查已安装的 DSH 插件，报告源码位置、判断依据与覆盖限制。0.2.7 已修复超大源码导致整个兼容性页报错的问题。[npm 插件](https://www.npmjs.com/package/dsh-plugin-compat-check)与 [GitHub Releases](https://github.com/lcy0121/dsh-plugin-compat-check/releases) 提供发行入口。

npm交付面板、详情/角标、`compat_check`、skill和内核，无CLI bin、不支持npx。CLI、安装检查、批量、作者CI和健康执行器从仓库工作区运行；源码安装须[构建完整tgz](../plugin/README.md#从源码构建安装)。

## 2. 现行判定与集成契约

### 2.1 证据与分析边界

AST 按 host/client/shared 保留真实位置，按宿主选出的包和合并补丁后生效的入口分析。动态、变异、遮蔽、逃逸、异步或超限时保守推断或弃权。能力守卫须控制实际调用。静态分析不执行目标、保存 prompt 或遍历任意服务。详见[语义](guide.md#参数与生命周期语义)及[提取](maintaining.md#提取器与探针维护)。

已登记 [DSH 0.3.0-rc.2](../rules/dsh-0.3.0-rc.2-review.json)，宿主 138 个服务、840 个方法名，客户端 8 个服务、46 个方法名。五个 Alpha 与 rc.1 只作差分。按[语义来源](../rules/dsh-0.3.0-rc.2-semantics-review.json)提示 Agent、会话、认证、工具与槽位迁移。旧 `agent-loop.agents` 列表在 rc.1 被拒，rc.2 忽略它，不会自动创建 Agent。

历史目录修正及推理槽位 `rawText`、`text` 的使用见[来源记录](../rules/dsh-0.2.1-rc.5-review.json)和[语义指南](guide.md#参数与生命周期语义)。

### 2.2 结论、影响与基线

certainty与impactBasis独立；ok且无已验证调用标vacuous，保留coverage。未观测不等于缺失，provide只是候选；必需inject须同目标合格absent才推断激活障碍，启用且可靠映射的FAILED/PENDING才构成相应fatal实测发现。采样不执行getter或保存属性值，超限保留未知；精确豁免不放行非法字段。

[基线schema2](../lib/baseline.mjs)按目标及判定身份隔离，锁内比较、原子写入；失败、不完整、取消或卸载不推进。身份不相容中性显示，证据减弱不称修复，坏/旧原件保留。[锁恢复](guide.md#本地状态锁恢复)须显式确认并证明持有者退出。

### 2.3 报告结构与兼容策略

[报告schema1](../lib/contracts.mjs)：CLI kind=`plugin-compat-check/result`，HTTP kind=`plugin-compat-check/report`；tool保留summary/text及report/baseline/cache。不兼容变更升schema，普通退出码为**0未发现冲突、1部分可用或未知、2不兼容、3工具/输入错误**。

缓存按目标/输入/观测身份隔离，有界single-flight及worker队列；失效结果不得发布或写基线，刷新失败保留旧成功及错误。提取与计算受独立worker监督，返回后重核身份再提交；单文件超限保留部分报告，整轮硬上限耗尽则报工具错误。[资源预算](guide.md#日常检查与源码交付)集中维护。

筛选/分页保留完整导出。issue-report不读写基线，终端转义低信任字段；报告须预览后手动分享。

### 2.4 DSH接入要点

新版侧栏「插件 → 兼容性」使用 `plugins.tab`，旧版保留 `settings.plugins.tab`。同一宿主只注册一次。详情和角标区分包、行与配置项，归属不明时隐藏。rc.2 的 Native / PTC 使用 `ToolStep.capture` 和 `tools.execute`，skill 经 provider 注册。见[维护指南](maintaining.md#维护入口与语法覆盖)。

主结果按依赖、处置、预检展开，辅助区默认收起，明细每页50项。三语只译固定模板。共享可见性轮询取消隐藏任务并丢弃迟到结果。

[HTTP](guide.md#本地http边界) 要求本机回环、完整同源与请求标记。新版四个路由启用强制鉴权并验证有效 owner peer，旧版调用 `connection.requestRejection`。401/403/503 在计算和写入前返回。私有 profile 不提供系统级隔离。

### 2.5 有限静态批量契约

[批量](guide.md#升级预检与有限批量)只扫1–16项固定版本/摘要的第三方本地包，不下载/执行，不借probe、豁免或基线。拒绝链接/特殊文件/官方包，保留全部发现与诊断；总码先3再最重0/1/2，previous须重扫且身份相容。手动Action只扫固定合成样本。

### 2.6 真实故障回归与呈现

[固定回归](maintaining.md#真实插件回归)按宿主分别锁定目录、制品与期望。rc.2 每轮 4 个制品、21 项动作，另有 4 次版本拒装。旧 rc.5 每轮 5 个制品、24 项动作。先封存预测，再取独立 HTTP、DOM 或磁盘结果。分列静态与服务观测、自然与受控、误报漏报与驱动错误。未安装的样本不参与业务评分。

### 2.7 升级前静态预检契约

`runUpgradePreview`仅支持精确**0.2.0-rc.2、0.2.1-rc.2、0.2.1-rc.3、0.2.1-rc.5、0.2.2-rc.1、0.2.2-rc.2、0.2.2-rc.3、0.2.2-rc.5、0.3.0-rc.2**，其余读输入前退出3。对同组私有字节分别判定，捕获/分析/清理受监督，清理失败不成功；不安装/升级/执行宿主，不借运行时、豁免、普通缓存或基线。

[预检 schema 1](../lib/upgrade-contract.mjs) 用 0、1、2 分别表示无新增或加重风险、有非致命或有致命风险。3 表示无法预检。rc.2 对声明且插入同名包的组合包按 profile 顺序取首个，保留相对路径、所属组合包和版本。两侧可从同一快照选取不同副本。路径或版本不明时不借用同名运行状态。见[参数与预算](guide.md#升级预检与有限批量)。

### 2.8 健康检查、人工处置与历史

[健康执行器](guide.md#可选功能健康检查)默认review，授权run才验真/安装制品并启动自有DSH/Chrome；只接受有预算的同源GET/只读DOM，不接作者脚本或账户/模型配置。面板仅导入历史JSON，不认证当前制品。[依赖图](guide.md#依赖关系与潜在影响)仅表示候选与潜在路径。

[人工处置](guide.md#发现的人工处置)绑定源码/目标/判定身份，不隐藏风险或改基线/豁免；保存须当前令牌，锁内重读并原子替换，陈旧草稿可复制/放弃，坏原件保留。[归档/历史](guide.md#人工处置归档与本地历史报告)须显式操作及完整备份；恢复只供参考，身份不相容中性显示，证据减弱不称修复，满额先导出再删除。

### 2.9 插件作者CI

默认矩阵包含`0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`、`0.3.0-rc.2`，只读同一构建包；默认阻断发现、未知、覆盖不足及vacuous。显式策略不放行工具错误，new须已审查且身份相容的JSON。各格式保留完整证据，超限失败；策略码与内核码分开，0仅表示满足策略。参数、预算及工作流统一见[作者流程](author-ci.md)。

## 3. 开发与文档维护约定

先复现再修，保留正反例，不重建快照求绿；`test/__baseline-versions.json`判据变更单独审查/提交。默认测试用只读profile副本，真实执行只清自有目录/PID组，账户/模型/外部写入分别授权。§6仅列待办，完成能力归入相应文档，历史细节留Git。移除运行文件前确认职责已替代，保留许可证和有效夹具。

## 4. 验收范围

公开发行见 [0.2.7](https://github.com/lcy0121/dsh-plugin-compat-check/releases/tag/v0.2.7) 及其[同包回执](https://github.com/lcy0121/dsh-plugin-compat-check/releases/download/v0.2.7/RELEASE-VERIFICATION.json)。0.2.8 仅本地验收。

2026-12-14 用同一份 0.2.8 包在独立配置中验收 DSH 0.3.0-rc.2（macOS Desktop 内置运行时、macOS/Linux npm）和 0.2.2-rc.5（macOS/Linux npm）。五组均通过浏览器复核单一入口、启停、鉴权恢复和快照，完成 0.2.7 → 0.2.8 → 0.2.7 → 移除。Linux 旧版一次保存返回 409，原因未定，独立复验通过。

两版均命中精确目录，双向预检通过。静态样本覆盖九版间 72 个方向。五个 Alpha 和 rc.1 普通检查提示回退，双向预检退出 3。

五组对超出 2 MiB 上限 1 字节的文件均返回部分报告，命中缓存并保留基线。插件自检仍有覆盖限制。业务回归共 66 次，另有 8 次预期拒装。样本内静态检查无误报，漏掉旧版侧栏编辑器保存 UTF-8 BOM 和 UTF-16LE 文件时的 2 次自然故障及两版共 28 次注入故障。Windows 实机仍待验收。[验收记录](current-state.json) · [操作指南](guide.md#日常检查与源码交付)

## 5. 验证入口

运行`npm test`、`npm run check`和`node plugin/scripts/prepublish-check.mjs`；发布前门禁不发布。成功TAP交给update-current-state更新计数。meta-check只读核对实际GitHub/npm，取数失败不算通过；[发布核对顺序](maintaining.md#同一制品发布核对)集中维护。

## 6. 后续工作

这里只列未完成事项。

1. **P1：继续交互评测与小规模真实用户试用。** 复核定位、字体、展开、主题/窄容器及误读、失败、误报与操作耗时；联系、收集、公开分别授权，不默认遥测。
2. **P2：等待上游修复与发行入口更新。** dshmarket 1.88.2 新装双查询失败已记警告，待核对桌面提示。#928 已关闭，按 #984 跟进失败原因展示，复验 Desktop 连续两次重启和手动移除再安装。1024 #22 仍开放，待出现 npm 入口后复验新装。对外反馈另行授权。[12 月 14 日核验记录](upstream-verification.md#2026-12-14入口复查)
3. **P2：Windows真实验收（依环境条件暂缓）。** 优先补本仓库issue #7–#10的Windows10 / DSH rc.5同一制品现场验证，记录版本、路径、启动方式及修复前后结果；同时验证安装、回收、权限、打包/诊断和自有资源清理。路径模拟及其它平台不替代实机结果，环境具备前保持未验收。
