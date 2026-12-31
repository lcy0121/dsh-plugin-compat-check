# 使用与验证指南

**0.2.11** 的 npm 包提供兼容性页、详情、角标、`compat_check` 和 skill。CLI、安装检查、批量、[作者 CI](author-ci.md) 和功能健康检查需同版源码。[安装](../README.md#快速开始) · [源码构建](../plugin/README.md#从源码构建安装) · [验收范围](current-state.json)

已认证精确目录为 `0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`。最低宿主声明不保证后续版本兼容。普通检查对未登记版本显示参考目录与警告，[预检](#升级预检与有限批量)拒绝比较。

## 面板与报告核实

1. 在 DSH 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 从侧栏打开「插件 → 兼容性」。旧版从左下角「更多」或头像进入「设置 → 内置插件 → 兼容性」。
2. 核对 profile、DSH 版本、检查时间、缓存和采样方式。面板与无参工具按启动信息定位。冲突时用 `compat_check({"profile":"my-profile"})` 或 CLI 的 `--nm` 明确目标。
3. 展开插件，按「下一步」核查源码位置、依据和覆盖限制。没有可比基线时只看本次结果。筛选、折叠和分页不裁剪完整导出。分享前预览路径和包名，源码、日志、探针及基线留在本机。

声明放行、插件激活或无发现都不能保证业务成功。市场安装与恢复还要核对 HTTP 完成、磁盘状态及激活，见[上游复验](upstream-verification.md)。Windows 实机仍待验收。

## 依赖关系与潜在影响

按端侧查看必需、可选、作用域及客户端注入声明，再核对提供者和加载状态。`provide` 只列候选，多提供者不自动选定。路径、环或连接只提示潜在影响，不能证明实际提供、激活或故障传播。图有截断提示，不安装依赖或修改判定。

## 参数与生命周期语义

方法目录、参数语义、运行时观测和业务结果分别取证。`rules/severity.json` 的 `apiSemantics` 独立记录官方 tag、归档和源码摘要。已认证的十四版中仅 `0.2.0-rc.2` 未登记语义，缺失或无效时标「语义未审查」。

### DSH 0.4.0-rc.1–rc.2

rc.2 保留 rc.1 的 API 签名，以下行为须另验。

- **文件权限**。POSIX 上 `write`、`apply_patch` 新建文本默认请求 `0644`，受 umask 限制，覆盖文件保留原权限。私有数据用 `0600`，重写时避免沿用过宽权限。
- **轮次分叉**。有收尾回复的已结束或手动停止轮次可从末尾分叉，包括回复后还有工具调用的情况。崩溃中断时禁用，无收尾回复时可能没有入口。

两版共用以下迁移规则。

- **服务注入**。关联服务键改用冒号，如 `forge:review`，调用仍写 `ctx.forge.review.read`。旧 `timer` 已移除，注入 `std:timer` 后用 `ctx.std.timer`。前置监听传 `{ prepend: true }`。
- **工具与 Agent**。预设直接选择 `tool-registry-native` 或 `tool-registry-ptc`。从工具顺序移除 workflow 和 Ralph。恢复会话用 `ctx.agents.resume({ resumeSessionId })`，导入会话数据用 `createFromData`。
- **工作区与会话**。文件坐标用 `{ path, hostId? }`，远程文件须带目标主机。会话停止事件按 `sessionIds` 逐项清理，搜索用 `searchStream`。
- **后台任务**。`JobRegistry` 具体子类实现 `detach`，检查调用者归属。首次转后台发一次 `detached`，核对任务列表和事件处理分支。

### DSH 0.3.0-rc.3–rc.5

Web、Desktop 与 SDK 内置 chat 只提供可用的 web_search 和 web_fetch。compat_check 返回 UNKNOWN_TOOL 时先新建 standard 会话，核对自定义预设和恢复会话的工具列表。CUA 默认启用与工具准入分开判断。

阻塞提问的 timeoutMs 与 wait 互斥。检查审批 rejectCountdown、提问 autoReject 和 appCastOverlays.register 时，动态参数保留未知。

- **Agent 与会话**。用 `ctx.agents` 创建或恢复 Agent。`agent-loop.agents` 在 rc.1 被拒绝，rc.2 被忽略。rc.1 的这条提示不扩展目录认证。状态、投影和授权分别核对 `ctx.sessionData`、`ctx.sessionProjections` 和 `ctx.deepseekAuth`。投影注册须等待完成，`stateVersion` 应为非负安全整数。
- **工具与界面**。条件注册 `register(tool, { when })` 已移除，改用 `AgentToolRegistry` 和 `include()`。插件页槽位由 `settings.plugins.tab` 迁至 `plugins.tab`。
- **同名包**。按 profile 顺序，首个插入该行并声明直接或可选依赖的组合包决定副本，否则按 profile 查找。检查 `packageSelection` 的来源、路径和版本，归属不明时不借用其他副本的运行状态。旧 CUA 组合包由宿主迁移，独立 CUA MCP 包另查。
- **共享安装**。即使共用 `node_modules`，各 profile 仍分别读取组合包顺序和兼容策略，加载状态、缓存、基线与人工处置也分开。动态导入等无法确定的入口会降低覆盖，检查器自检也可能只返回部分报告。

### 跨版本参数

- `uiWorkspace.startSession` 检查 `prompt`、`agentPreset`、`clearPreviousDraft` 的可知类型。自 0.2.1-rc.3 起，已登记版本还检查 `whenDraftExists` 的 `keep`、`replace`、`append`。显式值优先，省略通常保留草稿，`clearPreviousDraft: true` 仍可替换。空白未归档会话可在同一工作区复用，指定 preset 时按 preset 隔离。新建和发送须实测。
- 0.4.0 之前已审查语义的十一版均保留已弃用的 `ctx.timer.setTimeout` 和 `setInterval`。`sessions.retain` 提醒核对所有权、按需等待 ready、作用域结束时释放。这些说明不证明资源泄漏或执行失败。
- 自 0.2.1-rc.5 起，已登记版本的 `conversation.chat.reasoning.body` 提供原始 `rawText` 和显示用 `text`。渲染及翻译沿用 `text`，Content Factory 仍用 `text/running/labels`。检查器只定位 `slots.register`，不验证属性用途、签名或流式时序，不把读取 `text` 算作错误。
- 四个 0.2.2 版本对固定 `agent/request` 订阅和已知调用给出迁移提示。投影注册的 `stateVersion` 应为非负安全整数。rc.2、rc.3、rc.5 另提示 Agent 所有权、`Session.append` 单事件或数组、具名 Subagent/Team、interrupt preset、`AttachmentError`、动态 MCP 和管理器更新。见[分版审查](maintaining.md#025rc2与rc3独立适配)。
- 0.2.2-rc.5 对 LLM 流和 Session 事件提示 `CONTENT_REFUSED`。搜索优先显式提供方。自动模式根据 `llmProvider` 为 DeepSeek 官方或账号路由选 Messages，其他及无模型请求用 Search API。首选不可用时检查有无唯一可用提供方，Fetch 默认 HTTP。凭据、调用和取消另验。

已知错值列为非致命风险，接收者仅能推断时标疑似。迁移与生命周期提示不增加已验证调用。只记录参数类型和有限枚举，不保存 prompt 或思考正文。可分析常量别名与直接改写，遇动态值、展开、访问器、逃逸或冲突实参则保留限制。未覆盖完整签名、深层对象、返回值流及异步顺序。能力守卫只证明调用条件。

## 升级预检与有限批量

在仓库根目录运行。将 `profile` 换成实际路径。预检按同一快照分别选择两端副本，不安装、不执行插件，不使用探针、豁免或基线。

```sh
profile="$HOME/.dsh/profiles/desktop"
node bin/compat-check.mjs --nm "$profile" --dsh-version 0.4.0-rc.1 --upgrade-to 0.4.0-rc.2 --json
node bin/compat-check.mjs --nm "$profile" --dsh-version 0.4.0-rc.2 --upgrade-to 0.4.0-rc.1 --json
```

退出 0 表示无新增或加重风险，仍可有旧风险。1 表示新增或加重非致命风险，2 表示致命风险，3 表示无法预检。若两端副本不同，先读 `limitations`，差异也可能来自插件代码。支持文本或 `--json`，可带 `--no-baseline`，不与其他输出、观测、规则、目录或基线参数混用。

预检捕获上限 256 MiB、单文件 8 MiB、50000 项、32 层。捕获、分析、清理各限 10 秒，分析含根规则 8 MiB 读取与解析，worker 代际预算 512+64 MiB。清理独立执行，失败不得报成功。

静态批量按清单离线扫描 1–16 个第三方本地包。下例使用合成样本，预期退出 2，任一工具错误则退出 3。

```sh
node tools/static-batch.mjs --manifest test/fixtures/static-batch.json > batch.json
node tools/static-batch.mjs --manifest test/fixtures/static-batch.json --previous batch.json
```

`--hash <目录>` 计算排序后 POSIX 路径、长度和文件摘要的紧凑 JSON 的 SHA-256，忽略空目录及权限。`--previous` 须重扫同一清单，工具、规则与目录身份须相容。清单限 64 KiB，旧报告限 2 MiB。每包 4096 项、32 层、单文件 2 MiB、合计 16 MiB、报告 96 KiB，worker 10 秒、512+64 MiB，整批 60 秒。

## 可选功能健康检查

面板分列静态兼容性、运行时健康和业务验证，未执行标「未验证」。分别导入健康检查和[固定样本回归](maintaining.md#真实插件回归)的历史 JSON，按场景查看请求、写入和重载结果。门禁通过表示如期检出注入故障，不保证本机业务可用。离线导入不执行插件、不上传、不改静态结论或基线，摘要不证明作者身份。

仓库执行器默认只审查清单和执行计划。将下面的示例保存为 `health.json`，替换包名、版本、tgz 的 64 位小写十六进制 SHA-256、实际 DSH 版本和检查路径。

```json
{
  "schemaVersion": 1,
  "artifact": { "name": "example-plugin", "version": "1.0.0", "sha256": "<sha256>" },
  "dshVersion": "0.4.0-rc.2",
  "checks": [{ "id": "page", "type": "http", "path": "/", "status": 200 }]
}
```

```sh
node tools/functional-health.mjs --manifest health.json --artifact plugin.tgz
```

**显式授权后**才运行下条命令。`--run` 核对制品及宿主身份，只安装已验字节的私有副本，启动自有宿主。输出须选新文件。

```sh
node tools/functional-health.mjs --manifest health.json --artifact plugin.tgz --run --out result.json
```

使用自有宿主的签名会话，只允许同源回环 GET，拒绝重定向和作者脚本。HTTP 可断言 200–599 中的非 3xx 状态及 JSON 指针对应的标量。DOM 需自有 Chrome，主文档必须返回 2xx，再按 `path`、`selector`、`minCount` 和 `maxCount` 核对元素数。即使预期 0 个元素，错误页也不能通过。

HTTP 区分断连、超时、响应截断、非预期状态（含 503）、JSON 无效、指针缺失和值不符。显式期望 503 时可通过。

DOM 可加 `"readySelector":"main"` 等待就绪标记可见（最多 3 秒）、`"errorSelector":"#error"` 捕获可见错误。设 `"requireAvailable":true` 时，匹配总数仍受上下限约束，可见且未禁用、可接收指针的控件须至少达到 `minCount`（≥1）。每项重新打开页面，不点击。

| 资源 | 上限与约束 |
|---|---|
| 清单 | 64 KiB，1–32 项 |
| tgz | 压缩 32 MiB、解压 64 MiB。仅普通 USTAR，拒绝链接、扩展头、重复或危险路径 |
| 验真 | 非阻塞读取并核前后身份和实际字节。worker 限 10 秒，计入 180 秒总时限。同步 API 由调用方监督 |
| HTTP 响应 / 请求或导航 | 64 KiB / 3 秒 |

`reviewed` 只表示清单已审查。实际断言失败退出 1，身份不符、超时、取消、运行或清理错误退出 3。只清理自有资源，停止未确认时保留诊断和文件。执行器不提供账户或模型配置，实测通过仅覆盖已声明动作。

## 发现的人工处置

从主结果定位发现，核对类别、API、源码及依据，选择「待确认」「已复核」「误报」或「已修复」再保存。除「待确认」外必须填写依据。筛选不清除草稿，处置不隐藏风险、不改判定或基线、不授予豁免。

草稿只留在当前页面。同一报告刷新保留输入与焦点，身份变化或处置不可用时旧编辑区标过期并禁保存。请复制后重核或放弃。重载、离开前先保存或复制。

状态目录为 `$DSH_HOME/dsh-plugin-compat-check/`，未设 `DSH_HOME` 时使用 `~/.dsh` 下的同名目录。文件名中的目标摘要为 `profileId` 的 SHA-256。普通安装取 `node_modules` 真实路径，共享包目录时还计入声明该目录的 profile 路径。

- `reviews.<目标摘要>.json` 限 1 MiB、1000 条，每条依据最多 4000 字符。记录绑定目标与原始路径、观测模式、源码、插件、DSH、工具、规则、目录和发现。即使版本及文字不变，源码变化也须重审，旧记录保留。
- 保存须提交当前 `contextToken`、`findingId`、`status` 和 `note`。拒绝陈旧、跨目标、卸载后、非法字符和超限输入。锁内重读合并，同步临时文件再原子替换。
- 坏 JSON、结构错误、链接、特殊或超限文件只影响处置区。原件受保护，刷新不会覆盖。重建前独立备份并核实可信副本。

## 人工处置归档与本地历史报告

切换至[历史记录](../README.md#人工处置与历史记录)后加载。文件存入上述状态目录，限额按目标计算。

| 记录 | 文件 | 份数 / 单份 / 合计 |
|---|---|---|
| 处置归档 | `review-archive.<目标摘要>.<内容摘要>.json` | 100 / 1 MiB + 8 KiB / 101 MiB |
| 报告快照 | `report-snapshot.<目标摘要>.<内容摘要>.json` | 20 / 8 MiB / 64 MiB |

**归档**前加载容量。归档历史处置保留当前状态，归档全部也移走已保存的当前状态。二次确认后锁内核对修订，先同步完整备份再替换活动文件。坏文件、目录权限不安全或输入过期时拒绝操作。中断可能留下重复备份。恢复和导入只作历史参考，沿用依据须核对当前发现并另存。

**快照**须显式保存，含完整报告、身份、检查及保存时间。按备注、时间、版本、目标或插件检索，选择起止两份。目标及原路径、DSH、工具、采样、规则和目录一致才能判定方向。源码和插件变化单列，新增风险优先，证据减弱不算修复。不可比时可并列阅读。导入须匹配当前目标。

历史明细每页 50 项，读取、导出及比较不受主表筛选影响，不改普通报告、退出码或基线。先预览紧凑 JSON 中的路径和依据，再下载。满额先导出再显式移除，不自动轮转或上传。摘要只检损坏，详见[实现](maintaining.md#本地历史管理维护)。

## 本地状态锁恢复

基线、处置与锁要求当前用户独占的目录，新建权限为 0700，不自动改已有目录。遇到 `private/0700` 提示先停写，核实路径、所有者和用途。共享目录请改用独立 `DSH_HOME` 或 `--baseline-file`。仅本人确认独占的叶目录可手动 `chmod 700`，不要递归改父目录。

仓库 CLI 可检查基线或处置的 `.lock`。先指定确切路径，获孤锁令牌后再确认。

```sh
lock=/绝对路径/baseline.example.json.lock
node bin/recover-lock.mjs "$lock"
node bin/recover-lock.mjs "$lock" --confirm "刚检查得到的令牌"
```

锁含类型、完整路径、PID、用户、主机、起始估计、时间和随机标识。仅同机同用户、元数据匹配且系统确认持有 PID 不存在（ESRCH）时给令牌。确认时重查存活、inode 和内容。活跃、旧空锁或无法证明安全的锁拒绝恢复，不按年龄或 PID 复用猜测。

正常释放仅删本次持有的锁。恢复用 `.lock.recovery-lock` 排斥写入，保护锁遗留须停写后人工诊断，不通配或递归强清。恢复不改 JSON 或目录权限。

## 本地HTTP边界

四个接口均要求宿主鉴权和 `X-DSH-Compat-Request: 1`。报告（含元数据）与预检仅用 GET，处置和历史管理仅用 JSON POST。静态 CLI 和进程内工具不走 HTTP。

- DSH 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 验证宿主提供的 `peer` 为有效 `owner`。旧版使用 `connection.requestRejection(req)`。未认证或会话失效返回 401，非 owner 或来源不符返回 403，无法鉴权返回 503。拒绝发生在计算或写盘前。
- Host 和连接对端均须为本机回环。Origin 与 Referer 若存在，协议、主机及有效端口须一致。Fetch Metadata 仅接受同源 fetch，拒绝图片、导航等入口。无 Origin 的本机工具也须带标记和凭据，OPTIONS 不触发检查。
- 遇到 401 请从宿主入口重新登录，不分享登录 URL、令牌或 Cookie。旧版实测同 profile 同址同端口重启后，未过期的签名 Cookie 仍有效。启动令牌限当次进程，跨端口按 audience 隔离。反向代理另验。
- `POST /plugin-compat-check/history` 复用已有报告，拒绝外部指定状态路径。请求体上限 8 MiB + 16 KiB，读取限 5 秒，整次 20 秒，每代并发 2。卸载、取消或目标改变后不得提交迟到写入。

## 安装与probe执行环境

安装检查、`--probe-boot` 和健康检查 `--run` 会执行目标，须先授权。其 DSH 子进程仅继承 `PATH`、`SystemRoot`、`COMSPEC`、`PATHEXT`、`LANG`、`LC_ALL`、`TMPDIR`、`TEMP`、`TMP`，使用独立的用户目录、XDG、DSH、npm 缓存及 pnpm store（0700）和空 npm 配置（0600），设置 `ignore_scripts` 限制生命周期脚本。

默认不继承密钥、Node 预加载、模块路径、动态库注入、代理、证书或 npm 凭据，依赖这些设置的安装可能失败。请核实 PATH 中的程序。私有 profile 不能隔离系统文件或网络。探针会复制目标配置并重定位本地依赖，配置可能含秘密，插件仍可读取当前用户可读的文件。自行向 `command` 传入环境时须另审。

## 日常检查与源码交付

普通检查跳过大于 2 MiB 的单个源码文件，在「覆盖限制」列出路径、大小和上限。部分报告可缓存，不推进基线。缩小文件后重查会重新分析。整轮分析或回传超限则返回工具错误。

| 环节 | 默认上限或处理 |
|---|---|
| 清单 | 单文件 64 KiB，合计 50000 项、32 MiB、5 秒 |
| 每包源码 | 2000 个文件、目录及条目各 10000，单文件 2 MiB、合计 32 MiB、5 秒 |
| 每包 patch | 共用源码预算。单文件 64 KiB、64 文件、10000 个 YAML 节点、32 层，禁别名展开 |
| 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 组合包解析 | 256 个组合包、4096 次路径核对、512 文件、2 MiB。跨层合并最多 100000 个 YAML 节点 |
| 规则、目录、探针、旧基线 | JSON 各 8 MiB，拒绝非普通文件和叶子链接 |
| 整轮服务采样 | 50000 个输入、1000 项服务、10000 次属性访问、1 MiB JSON、100 ms |
| 单项服务采样 | 1000 个属性、200 个方法、12 层原型、64 KiB JSON、25 ms |
| 分析与回传 | 2000 个插件、20000 次服务引用、50000 个依赖、50000 个调用点（含语义位置）。提取和计算结果各 8 MiB，含报告、快照和分享文本 |
| 普通分析与身份检查 | 每内核并发 2、等待 32，排队可取消，超时与执行分计。CLI 和 `runAsync` 限 30 秒，宿主提取 30 秒、后续计算 10 秒，worker 代际内存 512+64 MiB |
| 缓存 | 最多 16 个目标，闲置 10 分钟或容量满时淘汰。身份扫描限 50000 条目、10000 目录、50000 元数据项、32 MiB、5 秒 |
| HTTP 报告 | 宿主列表 1.5 秒、身份检查 12 秒、单轮计算 45 秒（持续变化时最多 3 轮）、处置读取 5 秒、客户端读取与解码 50 秒 |

服务采样只读描述符，不执行 getter、不留属性值。名称、转义、身份及截断说明计入字节。未采样项保持未知，仅降低使用相关服务的插件覆盖。原生枚举无法中断，时间限制按检查点执行。可调预算只可降低，不保证硬实时、跨进程总量或 RSS 上限。

目录逐项核验后排序，文件以非阻塞方式核对类型、大小及前后身份。包根允许 pnpm 链接，源码和 patch 链接须留在包内。清单枚举不完整返回工具错误。刷新失败保留上次成功结果及错误，失效任务不得发布结果或推进基线。同步 `run` 由调用方监督，探针安装、启动与前后分析分别计时。

静态工具支持 Node `^22.19.0 || >=24`。宿主验收核对实际运行时，已登记的 0.2.2 要求 Node ≥24.9.0，自 0.2.3-alpha.2 起要求 `^24.22.3 || >=26.13.1`。源码检查、归档及同包验证见[维护入口](maintaining.md#维护入口与语法覆盖)。

## 工程与真实集成

首条命令使用合成输入。真实集成需可信 DSH、pnpm、Chrome（可指定 `DSC_CHROME`）及相应下载和执行授权。账户及模型另行授权。

```sh
node tools/engineering-check.mjs
DSC_SLOW=1 node --test test/engineering-live.test.mjs test/profile-lock.test.mjs test/owned-process.test.mjs test/debugger.test.mjs
DSC_ACCEPTANCE_DSH_VERSION=0.4.0-rc.2 DSC_REQUIRE_RC2_UI=1 node tools/rc2-live.mjs
```

仅清理自有目录和进程组。Darwin 负例因缺编译器跳过时不计为通过。`DSC_EXECUTION_DIAGNOSTICS` 可指定私有诊断目录，不导出参数、环境或 stderr 正文，分享前仍须预览。

基础驱动用 `DSC_RC2_ARTIFACT` 选择 tgz，省略时独立打包。完整 UI 复用该包还须传 `DSC_RC2_ARTIFACT_RECEIPT`。见[同一制品发布核对](maintaining.md#同一制品发布核对)及[真实插件回归](maintaining.md#真实插件回归)。
