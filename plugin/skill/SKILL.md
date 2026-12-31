---
name: dsh-plugin-compat-check
description: 用 0.2.11 检查 DSH 插件兼容性，预览升级风险，排查工具不响应、界面消失和报告异常。支持 DSH 0.4.0-rc.2。Check installed DSH plugins, diagnose missing features and preview upgrade risks.
---

# dsh-plugin-compat-check

**0.2.11** 检查已安装的 DSH 插件。先确认配置（profile）和宿主版本，再区分当前故障与升级风险。向用户说明结论、证据位置、未覆盖范围和下一步。没有发现冲突也可能有业务故障。

## 选择入口

- **当前状态**　优先调用 `compat_check({})`。读取 `toolVersion`、`exitCode`、`report`、`baseline`、`cache` 和 `reviews`。工具和面板默认使用当前宿主配置。无法确认配置时询问名称，再传 `compat_check({"profile":"my-profile"})`，不要猜 desktop。
- **升级风险**　调用 `compat_check({"upgradeTo":"0.4.0-rc.2"})`。当前版本取自宿主，结果在 `upgradePreview`，`report` 为 null。只接受 `profile` 和 `upgradeTo` 两个可选参数。
- **查看面板**　DSH 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 用侧栏「插件 → 兼容性」。旧版从「更多」或头像进入「设置 → 内置插件 → 兼容性」。中英韩界面保留原始证据。遇 401 重新打开宿主登录入口，403 核对本机、同源与 owner 身份，503 检查鉴权服务。勿索取登录 URL、令牌或 Cookie。

没有工具时从含 `bin/compat-check.mjs`、`lib/`、`rules/` 的仓库运行 CLI。npm 插件没有 CLI bin，不支持 npx。经授权用 `npm ci --ignore-scripts` 安装根依赖。示例中的配置和版本须替换为实际值。仅当终端与目标宿主一致时用 `dsh --version` 确认宿主版本。检查器的 `--version` 返回工具版本。

```sh
node bin/compat-check.mjs --help
node bin/compat-check.mjs --version
node bin/compat-check.mjs --nm "${DSH_HOME:-$HOME/.dsh}/profiles/my-profile" --dsh-version 0.4.0-rc.2 --json
node bin/compat-check.mjs --nm "${DSH_HOME:-$HOME/.dsh}/profiles/my-profile" --dsh-version 0.4.0-rc.1 --upgrade-to 0.4.0-rc.2 --json
```

### 普通检查

| 参数 | 行为 |
|---|---|
| `--nm <dir>` | 必填，传 profile 或 node_modules 目录 |
| `--dsh-version <v>` | 指定实际宿主版本。独立探针文件不自动补值 |
| `--json` / `--quiet` | 完整 JSON / 结论行 |
| `--no-baseline` / `--dry-run` | 不读写基线 / 只比较不保存 |
| `--baseline-file <path>` | 指定基线文件 |
| `--probe <json>` | 读取同目标观测，优先于启动探针 |
| `--probe-boot` | 经授权复制配置、安装探针、启动临时宿主并执行目标 |
| `--probe-timeout <秒>` / `--probe-keep-dir <dir>` | 启动等待上限（默认 40 秒）/ 保留探针材料的私有目录 |
| `--rules <json>` / `--catalog <json>` | 覆盖规则 / 目录，不能扩大认证范围 |
| `--issue-report` | 输出故障报告，不读写基线，与 JSON、quiet 互斥 |

先核对 `catalog` 的目标、参考版本、摘要、选择方式与警告。普通检查选择不高于目标的最新登记目录，显式目录优先。未知版本请省略 `--dsh-version`。此时或目标太旧时只参考 0.2.0-rc.2。回退和自定义目录均为 `verified=false`。摘要不符或顶层别名冲突时无法判定。目录认证只覆盖对应版本的目录字节。

默认在 `$DSH_HOME/dsh-plugin-compat-check/` 按配置、路径与模式读写基线。静态与进程内检查可能使用不同证据和基线。单文件超过 2 MiB 时跳过该文件，继续检查其他文件，报告路径、实际大小与上限。部分报告可缓存，只有完整成功的检查才推进基线。保留旧版与损坏原件。

### 升级预检

当前已认证目录仅为 `0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`。两端都要精确匹配。未登记版本或范围返回 `unsupported-version` 和退出码 3。CLI 除目录和两个版本外只可加 `--json` 和无额外效果的 `--no-baseline`。

读取 schema 1 的 `plugin-compat-check/upgrade-preview`。先看 `changes`、`summary` 和 `limitations`，再对照 `currentReport` 与 `targetReport`。两侧使用同一快照，不执行升级，不启动宿主，不读探针、豁免、基线或普通缓存。核对 `packageSelection`，两端可能选中不同副本。

## 解释结果

| 退出码 | 普通检查 | 升级预检 |
|---|---|---|
| 0 | 未发现冲突 | 无新增或加重风险，仍可能有旧问题 |
| 1 | 部分可用或未知 | 新增或加重的风险均非致命 |
| 2 | 不兼容 | 有新增或加重的致命风险 |
| 3 | 工具或输入错误，无法判定 | 无法预检 |

插件数为零先核对路径。保留退出码，逐项写明严重度、类别、API、依据与下一步。API 位置用真实 `file:line`，不要为 loader 或声明补造行号。

- `certain` 表示静态事实或合格观测支持该发现，`suspected` 必须注明疑似。`impactBasis=measured` 须有对应实测，`inferred` 仅为推断。不要从确定性推断业务影响。
- `vacuous=true` 表示可用但已验证调用数为零。转述 `coverage` 中的解析、读取、动态绑定、预算和客户端限制。验证业务须另核请求、持久化或界面。不要猜测替代 API 或修复版本。

以下是 `test/fixtures/labels` 合成样本在 DSH 0.2.1-rc.2 下禁用基线后的前七行，退出码 2。

```text
插件数: 4    有运行时面: 否（方法级结论降为「疑似」）
目标 DSH：0.2.1-rc.2
参考目录：0.2.1-rc.2 · SHA-256：90b4ae484ebc6660c53e5c9ad14ba657581534b30e8222c636c759e19587f743
目录认证范围：0.2.1-rc.2；仅核验内置目录字节及对应精确版本的集成；不代表业务验收或运行时观测。

工具版本: 0.2.11    证据覆盖有限: 4 个插件
结论: 可用 2    部分可用 1    不兼容 1    未知 0    （其中 2 个「可用」没有已验证调用，不等于业务通过）
```

## 复核证据

### 运行状态与加载路径

1. 优先用当前进程观测或已有探针。CLI 也会查找旁置 `probe-report.json`。核查来源和目标。`observationVersion=1` 绑定配置、DSH 与采样时间，24 小时内有效，未来容差 5 分钟，含边界。时间缺失或非法时撤回服务和 loader 证据。旧报告只认显式键，省略表示未采样。
2. DSH 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 按配置顺序选首个插入该行且声明直接或可选依赖的组合包。核对包名、版本和路径，归属不明时保留未知。旧 CUA 组合包迁移由宿主处理，不能据此推断独立 MCP 包失效。
3. 只有可靠归属且启用的 FAILED/PENDING 条目才支持相应的实测致命发现。必需注入项须有同目标观测明确缺失才推断激活障碍。可选或子作用域依赖、候选提供方、依赖图路径或环都不能证明实际故障。服务存在但方法缺失另判。目录缺项、未采样和 try/catch 均不足以证明运行时行为。

仅在授权后启动探针。目标代码可访问用户可读文件，临时配置不提供系统级隔离。只清理自有目录和进程组，不借用户账户、模型配置或生产接口验证。静态提取可单独运行 `node lib/extract.mjs <nm> <输出目录>`。

### 声明与豁免

DSH 自 0.2.1-rc.1 优先读取插件自身的 `engines.dsh`，字段缺失才回退官方 peer。旧版以 peer 为准，engines 仅提示。空值或非法范围有风险。peer 的 `workspace:^`、`workspace:~`、`workspace:*` 按当前精确版本处理，engines 不接受。声明冲突只能推断风险。

只读 node_modules 同级的 `compatibility.json`，如 `{"sample@1.0.0":["0.2.1-rc.5"]}`。插件名、插件版本与 DSH 精确匹配才能豁免范围冲突。包内自报无效，不代写豁免，不绕过非法字段或 API 检查。无效项限制覆盖，坏 JSON、非普通文件、不可读或超过 64 KiB 时按未观测处理。

### 版本差异

除 0.2.0-rc.2 外，已登记版本另有精确语义规则。只解释可定位的调用或配置。动态值、逃逸或跨函数归属不清时弃权。迁移提示本身不计致命故障或已验证调用，也不证明回调、释放顺序或执行结果。

- **0.4.0-rc.2**　API 签名沿用 rc.1。POSIX 上新建文本默认请求 `0644`，实际权限受 umask 限制。私有文件显式指定 `0600`。分叉时区分手动停止和崩溃中断。
- **0.4.0-rc.1 起**　注入键改用冒号，属性访问仍用点号。`timer` 已移除，改用 `std:timer`。预设直接选 Native 或 PTC。远程文件核对 hostId，停止会话按 sessionIds 清理。任务转后台核对 detach 与 detached，避免重复展示。
- **0.3.0-rc.3–rc.5**　内置 chat 在 Web、Desktop 和 SDK 仅开放可用的 web_search、web_fetch。compat_check 返回 UNKNOWN_TOOL 时先新建 standard 会话，另查自定义预设和旧会话保留的工具列表。
- **0.3.0-rc.3–rc.5**　Agent 创建和恢复用 `ctx.agents`。会话与投影分别检查 `ctx.sessionData`、`ctx.sessionProjections`，授权用 `ctx.deepseekAuth`。旧 `tools.register(tool, { when })` 条件激活已移除。插件页用 `plugins.tab`，Native 直接调用工具，PTC 经 `run_code`。旧 `agent-loop.agents` 在 0.3.0-rc.1 被拒，在 rc.2 被忽略，不会创建或恢复 Agent。rc.1 的提示不代表预检支持。
- **0.2.2 系列**　核对 Agent 与请求订阅、投影 `stateVersion`（非负安全整数）。从 rc.2 起另核调用方、子代理、工具并行条件、Session 事件、附件与 MCP 更新。rc.5 还提示 `CONTENT_REFUSED` 和搜索选路。详见仓库 `docs/guide.md`。
- **会话与槽位**　`startSession` 核对已知的 prompt、agentPreset 和 clearPreviousDraft 类型。除 0.2.1-rc.2 外，有语义规则的版本还核对 whenDraftExists（keep、replace、append），显式新字段优先。草稿不代表已发送。0.4.0 前的 timer 弃用与 sessions.retain 生命周期只提示覆盖。从 0.2.1-rc.5 起，推理槽位展示用 text，原始输出用 rawText。不要采集思考正文。

## 处置与历史

- 人工记录 `pending`、`reviewed`、`false-positive`、`fixed` 不改判定、退出码、基线或豁免。经用户明确要求才保存。除 pending 外须填写依据。记录绑定源码、目标、插件、规则与发现身份。`needs-review` 须复核，旧草稿不能保存。刷新前先复制草稿。遇损坏、超限或忙碌时保留原件。
- 锁恢复先运行 `node bin/recover-lock.mjs <确切.lock路径>`，再以本次 token 确认。仅同主机、同用户且系统证明持有 PID 已退出时恢复。不按年龄猜测，不递归清理保护锁、JSON 或临时文件。
- 导入健康记录、处置归档或快照只供历史参考。SHA-256 不能证明来源。归档前确认并完整备份。快照显式保存，身份不相容时中性显示，证据减弱不称修复。满额先导出再删除。
- `tools/functional-health.mjs` 默认审阅。仅获准安装、执行与测量时才按仓库指南启用运行模式并指定新输出文件。核验 USTAR 摘要、包名、版本和本机 DSH。只做同源 GET 与只读 DOM，最多 32 项，单次请求或导航 3 秒，响应 64 KiB，整轮 180 秒。超时、取消、断言或清理失败不计成功。

## 分享故障报告

```sh
node bin/compat-check.mjs --nm "${DSH_HOME:-$HOME/.dsh}/profiles/my-profile" --dsh-version 0.4.0-rc.2 --issue-report > issue-report.md
report_status=$?
```

核对目标、参考目录和回退警告。此命令不启动宿主，仍可能读取旁置探针。报告省略绝对路径、日志、源码、探针和基线，保留包名与包内位置。脱敏可能不完整，须预览并由用户决定是否分享。生成报告不授权上传或发帖。

市场安装与恢复要分别核对写盘、HTTP 和激活，见 `docs/upstream-verification.md`。验收范围见 `docs/current-state.json`。Windows 实机及业务功能需单独验证。
