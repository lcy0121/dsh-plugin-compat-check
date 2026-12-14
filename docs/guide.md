# 使用与验证指南

本指南适用于**0.2.8**。npm 交付面板、`compat_check` 和 skill。CLI、健康执行器和作者 CI 从仓库运行。安装见[README](../README.md#安装与使用)，源码构建见[打包说明](../plugin/README.md#从源码构建安装)，提交、归档与平台证据见[current-state](current-state.json)。

已认证精确目录为`0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`、`0.3.0-rc.2`。最低宿主声明不认证未来版本。

0.3.0-rc.2 从侧栏「插件 → 兼容性」进入。旧版从左下角账号菜单进入「设置 → 内置插件 → 兼容性」。面板与无参工具按启动身份定位。冲突时用 `compat_check({"profile":"my-profile"})` 或 CLI 路径明确指定。Windows 路径模拟不能替代实机。

## 参数与生命周期语义

精确语义位于`rules/severity.json.apiSemantics`，独立记录固定tag、归档及所审查文件摘要；旧版、未知版或坏记录显示“语义未审查”，不借邻近版本认证。

- `uiWorkspace.startSession` 核对已知 `prompt / agentPreset / clearPreviousDraft` 类型。从 0.2.1-rc.3 起的登记版本也检查 `whenDraftExists=keep / replace / append`。已知错值是非致命风险，弱 Context 标疑似。能力守卫只证明调用条件。
- 支持 `whenDraftExists` 的版本以其显式值优先。省略通常保留草稿，`clearPreviousDraft:true` 仍兼容 replace。可复用同工作区未归档空白会话，指定 preset 时按 preset 隔离。实际新建和发送另验。
- 八个已审查语义版本的`ctx.timer.setTimeout / setInterval`仍保留但已弃用；`sessions.retain`提示所有权、按需等待ready及作用域结束时release/disposal。两类只进覆盖说明，不证明泄漏或失败。
- 0.2.1-rc.5、四个已登记的 0.2.2 和 0.3.0-rc.2 的`conversation.chat.reasoning.body`提供原始`rawText`和显示`text`；普通渲染/翻译继续用text，Content Factory仍用text/running/labels。静态提示只定位slots.register和迁移限制，不验证props用途、签名处理或流式时序，不把text使用报错，不新增发现或已验证调用。

只保存所核参数的类型/有限枚举标签，不执行代码或保存prompt/思考正文。常量别名与直接改写可分析；未知副作用、动态、展开、访问器、逃逸及不同helper实参合并弃权。完整签名、实参数量、深层对象、异步时序和所有权证明未覆盖。JSON、CLI、面板、预检及作者CI共用判定，目录/语义/运行时/业务证据分别记录。

四个0.2.2版本另对固定agent/request订阅和已证明服务调用给迁移提示，并核可证明的投影stateVersion。rc.2/rc.3/rc.5还覆盖Agent caller/initiator与ownerCtx、Session.append单事件/数组、具名Subagent/Team及interrupt preset、AttachmentError、动态MCP和manager更新方式。仅定位已证明Context入口，不新增fatal或已验证调用，不证明返回对象流、callback、await/dispose先后；未知与逃逸弃权。各版独立审查，详情见[维护指南](maintaining.md#025rc2与rc3独立适配)。

静态工具支持 Node 22.19.0。宿主验收按实际运行时检查，已登记的 0.2.2 要求 Node ≥24.9.0，自 0.2.3-alpha.2 起要求 `^24.22.3 || >=26.13.1`。普通检查不改宿主配置。

0.2.2-rc.5 为已证明的 LLM 流和 Session 事件提示 `CONTENT_REFUSED`。搜索显式提供方优先，自动按 `llmProvider` 为 DeepSeek 官方或账号路由选 Messages，其余或无模型请求用 Search API。首选不可用时检查是否有唯一可用提供方，Fetch 默认 HTTP。提示保留凭据、实际调用和取消时序的覆盖边界。

### DSH 0.3.0-rc.2

- 只对能定位的调用提示迁移。Agent 创建和恢复改用 `ctx.agents`，状态与投影分别核对 `ctx.sessionData` 和 `ctx.sessionProjections`，授权用 `ctx.deepseekAuth`。工具条件注册 `register(tool, { when })` 已移除。插件页槽位从 `settings.plugins.tab` 迁至 `plugins.tab`。
- 0.3.0-rc.1 拒绝 `agent-loop.agents`，rc.2 忽略它，需显式创建或恢复 Agent。rc.1 只提供该配置提示，普通检查保留目录回退警告，预检退出 3。
- 同名包按 profile 顺序，首个插入该行且声明直接或可选依赖的组合包决定副本。无此声明时按 profile 查找。核对 `packageSelection` 的来源、路径和版本，归属不明时不借用同名副本的运行状态。旧 CUA 组合包由宿主迁移，独立的 CUA MCP 包另查。
- 两个 profile 即使共用一个 `node_modules`，也分别读取各自的组合包顺序和兼容策略。加载状态、缓存、基线和人工处置均按 profile 区分。检查器自身含动态导入，扫描到这类静态无法解析的入口时会保留覆盖限制，部分报告不推进基线。

## 可选功能健康检查

面板只离线导入用户选定的历史JSON，验证声明摘要并显示实测/清理结果；不安装、执行、联网或上传。版本匹配不证明当前制品相同，SHA-256不是作者签名；导入不改变静态发现、基线、人工记录或豁免。

仓库执行器默认review：

```sh
node tools/functional-health.mjs --manifest <清单.json> --artifact <本地插件.tgz>
```

最小清单示例，身份、版本和控件必须替换为实际目标：

```json
{
  "schemaVersion": 1,
  "artifact": { "name": "example-plugin", "version": "1.0.0", "sha256": "<tgz字节的64位SHA-256>" },
  "dshVersion": "0.2.2-rc.3",
  "checks": [{ "id": "page", "type": "http", "path": "/", "status": 200 }]
}
```

执行器使用自有宿主的签名会话，仅允许同源回环 GET，拒绝重定向。HTTP 可检查状态码和 JSON 指针指定的标量值。DOM 检查（`"type": "dom"`）要求主文档返回 2xx，按 `path`、`selector` 和 `minCount`/`maxCount` 核对元素数量，不接受作者脚本。清单绑定包名、精确版本、tgz 摘要和本机 DSH 精确版本。

| 资源 | 上限 |
|---|---|
| 清单 / 检查数 | 64KiB / 1–32项 |
| 制品 | 压缩32MiB、解压64MiB；仅普通USTAR，拒绝链接、扩展头、重复/危险路径及身份不符 |
| 验真 | 非阻塞描述符、前后身份/实际字节核验；worker10秒，纳入总180秒 |
| HTTP响应 / 每项请求或导航 | 64KiB / 3秒 |

通过后仅安装已校验字节的私有副本，不重开原件；失败不安装。同步验真API须调用方监督。显式执行需当次授权：

```sh
node tools/functional-health.mjs --manifest <清单.json> --artifact <插件.tgz> --run --out <新JSON路径>
```

run会安装并执行所选插件，私有profile不是OS沙箱。只使用自有profile/Chrome，不供应账户或模型配置；目标版本/制品不符、超时、取消、断言或清理失败均不得标成功。只清理自有资源，清理未确认时保留诊断/文件；历史结果不能认证当前业务。

## 依赖关系与潜在影响

面板按端侧、required/optional/scoped/client包inject列出潜在提供者及loader状态。声明provide只是候选，多提供者不擅自选定；路径、环和连接不证明实际提供、激活、故障传播或业务影响。截断必须可见，不自动安装或修改判定。

## 发现的人工处置

界面步骤见[README](../README.md#人工处置与历史记录)。主结果与处置按context/finding双向定位，显示类别/API/源码及依据摘要；插件/状态筛选不隐藏草稿或原风险。状态为pending/reviewed/false-positive/fixed，必须填写依据并显式保存，不改判定/基线或授予豁免。草稿只驻留当前页面会话：同报告修订不重置输入/焦点，身份变化或处置不可用则保留旧编辑区、标过期、禁保存，可复制后重核或放弃；重载/离开前先保存或复制。坏可选记录仅使本区域不可用，分享前核对敏感信息。

位置为`$DSH_HOME/dsh-plugin-compat-check/reviews.<canonical-node_modules路径SHA256>.json`；未设DSH_HOME时使用`~/.dsh`。记录绑定目标/原观察路径、模式、源码、插件/DSH、工具/规则/目录及finding身份；即使版本/发现文字未变，源码变化仍需重审。旧记录保留为历史，当前显示needs-review。

保存要求当前contextToken、findingId、status和note，不接受HTTP指定路径。单文件1MiB、1000条、每条依据4000字符。陈旧/跨目标/卸载、控制字符及超限输入拒绝；锁内重读合并、临时文件同步后原子替换。坏JSON/结构、链接、特殊或超限文件保留原件，不以刷新覆盖；需核实可信备份。确认重建时先独立备份原件，重建不是风险改善。

## 人工处置归档与本地历史报告

两个管理区默认收起、不后台读取；操作见[README](../README.md#人工处置与历史记录)，实现见[维护指南](maintaining.md#本地历史管理维护)。未设DSH_HOME时使用`~/.dsh`，以下文件均在`$DSH_HOME/dsh-plugin-compat-check/`。

| 记录 | 路径及容量 |
|---|---|
| 处置归档 | `review-archive.<目标SHA256>.<内容SHA256>.json`；每目标100份，每份1 MiB+8 KiB、合计101 MiB；封装空间不扩大活动处置1 MiB/1000条上限 |
| 报告快照 | `report-snapshot.<目标SHA256>.<内容SHA256>.json`；每目标20份、单份8 MiB、合计64 MiB；含完整报告、目标/工具/规则/目录/源码身份、检查及保存时间 |

“加载处置容量与归档”读取实际容量；归档历史处置保留当前状态，归档全部也移走当前已保存状态。二次确认后锁内核修订，先同步完整身份/依据备份，再原子替换活动文件；中断可能留重复备份，失败不清空原件。坏文件、共享目录或陈旧输入拒绝操作。恢复/导入只进历史参考库，不授予当前已复核；复制依据、核实当前发现后另存。

历史快照仅在显式保存时创建；加载后按备注/时间/版本/目标/插件检索。选择起点/终点，仅同目标及原路径、DSH、工具、采样方式、规则和目录才判方向，插件/源码变化单列；证据变弱不称修复，新增风险优先。不可比时中性提示，两份完整报告仍可查看。导入须匹配当前规范目标路径，不认证当前制品。

历史读取/导出/差分不受主表筛选影响，明细每页50项；不改普通报告、退出码或基线。导出先预览再下载紧凑JSON，注意路径/依据隐私；满额先导出再显式移除，不自动轮转、上传或遥测。摘要只检损坏，不是签名/当前业务认证，Windows仍待实机验收。

`POST /plugin-compat-check/history`沿用宿主会话、完整同源及请求标记；请求体8 MiB+16 KiB、读取5秒、整次20秒、每代最多2个并行。HTTP不接受状态路径；管理复用已生成报告，不重跑体检。卸载/取消/目标变化不得提交迟到写入。

## 本地状态锁恢复

锁、基线与review共用当前用户所有且无组/其它权限的目录，新建0700；已有不安全目录拒绝读写、不隐式chmod。遇到private/0700诊断，先停写并核对路径、所有者和用途；共享/借用目录改用独立状态目录（review可隔离DSH_HOME，基线可用baseline-file）。只有本人确认独占的叶目录才手动`chmod 700 <确切目录>`；不递归、不改已有父目录。

`<原JSON>.lock`记录类型/确切路径、PID、用户/主机、起始估计、时间及随机标识。起始估计不是OS出生时间证明，不按年龄或PID复用清锁。恢复CLI仅在仓库提供：

```sh
node bin/recover-lock.mjs /绝对路径/baseline.example.json.lock
node bin/recover-lock.mjs /绝对路径/baseline.example.json.lock --confirm <刚检查得到的token>
```

review锁使用相同入口。只有同主机/用户、完整匹配元数据且系统确认持有PID不存在（ESRCH）时才给孤锁token；确认时重查存活、inode及内容。活跃、旧空锁或无法证明安全的锁拒绝自动恢复。

正常释放只移除本次持有的同一锁；恢复使用`.lock.recovery-lock`排斥写入。若保护锁遗留，须停用写入者后人工诊断，不递归强清、通配删除或凭时间猜孤锁。恢复不修复目录权限，也不修改JSON；Windows真实恢复未验收。

## 安装与probe执行环境

仅显式安装检查、probe-boot或健康run才执行目标。其DSH子进程只继承PATH、SystemRoot、COMSPEC、PATHEXT、LANG、LC_ALL、TMPDIR、TEMP、TMP，使用自有0700 HOME/USERPROFILE/XDG/DSH_HOME/DSH_AGENTS_HOME、npm缓存/pnpm store及空0600 npm配置，设置ignore_scripts限制lifecycle。

不默认继承密钥、Node预加载/模块路径、动态库注入、代理、证书及npm凭据；依赖这些条件的安装会明确失败。PATH仍选择可信程序；白名单不是文件/网络沙箱。probe按原逻辑复制目标profile配置并重定位本地依赖，配置可能含秘密，目标代码仍可访问用户可读文件。通用command调用方显式传入的环境不属于默认隔离承诺。

## 本地HTTP边界

报告（含元数据）/预检仅GET、人工处置和历史管理仅JSON POST，均须`X-DSH-Compat-Request: 1`。缺标记、非本地Host/对端、异源Origin/Referer或跨来源Fetch Metadata返回403；同源含协议、主机及有效端口。只接受同源fetch的mode/destination，不接收图片、导航等子资源入口，OPTIONS不执行检查。

0.3.0-rc.2 的四组路由都要求宿主鉴权，并校验处理器收到的 `peer` 身份为 `owner` 且会话有效。旧版走 `connection.requestRejection(req)`。未认证或凭据失效返回 401，非 owner 或来源不符返回 403，鉴权不可用返回 503。拒绝时不计算报告或写盘。

标记不能替代会话。无 Origin 的本机工具也须带标记和有效凭据。无法确认回环地址时返回 403。401 时从宿主登录入口换取 Cookie，勿把登录 URL、令牌或 Cookie 贴入报告。静态 CLI 和进程内工具不走 HTTP。

旧版验收中，同 profile、同地址端口重启后未过期的签名 Cookie 仍有效。启动令牌限当次进程，跨端口由 audience 隔离。回归覆盖跨端口图片、同源恢复与过期凭据。结论限本机，可信插件与系统用户沿用宿主权限，反向代理另验。

## 日常检查与源码交付

CLI 分析和 runAsync 的 worker 限时 30 秒，代际内存预算为 512+64 MiB。宿主提取限时 30 秒，随后判定、关系图、渲染及基线快照共用 10 秒。父线程复核身份后提交基线。同步 run 由调用方监督，探针安装、启动及前后分析分别计时。

| 输入/状态 | 上限或策略 |
|---|---|
| 清单 | 单文件64KiB；整体50000项/32MiB/5秒 |
| 每包源码 | 2000文件、10000目录及条目，单文件2MiB/总32MiB/5秒 |
| patch | 共用源码文件/字节预算；单文件64KiB、64文件、10000 YAML节点/32层，别名展开0 |
| 规则/目录/probe/已有基线JSON | 各8MiB；拒绝非普通文件和叶子链接 |
| 缓存 | 最多16目标，闲置10分钟或满容量按最近访问淘汰，取消任务并释放绑定 |
| HTTP报告截止 | 宿主列表1.5秒；身份检查12秒；单轮计算45秒（输入连续变化最多重试3轮）；处置读取5秒；客户端整次读取/解码50秒 |
| 整轮服务采样 | 最多1000服务、10000属性访问、1MiB完整JSON与100ms协作截止；输入枚举最多50000项；服务名/身份/截断元数据计入字节，未采样服务保持未知，预算只可降低 |
| 单服务结构采样 | 最多1000个属性条目、200个方法、12层原型、64KiB保留JSON及25ms协作截止；只可降低。名称含UTF-8/JSON转义计费，不保留属性值、不执行getter；超限保留截断原因，未采样方法未知 |
| 缓存身份扫描 | 50000条目/10000目录、50000元数据项，读取合计32MiB/5秒 |
| 分析语义/回传 | 最多2000插件、20000服务引用（全局服务数与逐插件服务数之和取大者）、50000依赖及50000调用点；提取结果、计算结果（含报告/快照/分享文本）各8MiB；服务索引避免全数组重扫，超限报工具错误、不返回截断成功或推进基线 |
| 普通分析/身份worker | 同内核实例并发2、等待32；等待可取消/独立超时，准入后另计执行预算 |

服务反射的单次原生枚举不可中断，不承诺硬实时或中间分配的RSS上限；时间/属性/字节预算限制继续遍历与保留结果。单服务及整轮截断在全局说明可见，只降低实际消费截断/未采样服务的插件覆盖，不连带已取得完整证据的无关插件。

普通检查遇到超过 2 MiB 的源码文件时继续扫描。打开该插件的「覆盖限制」查看路径、实际字节数与上限。部分报告可命中缓存，不能推进基线。文件缩小后再次检查会重新分析。整轮资源上限见上表。

目录逐项核验后再排序，文件以非阻塞描述符核对类型、大小及前后身份。包根pnpm链接可解析，源码/patch链接须留在包内；超限、变化或不可读保留诊断，清单枚举不完整报工具错误。compatReport使用相同规则/probe检查；采用独立进程内观测也保留坏probe原因。辅助终端输出（labels、直接提取、规则库存、到货）对名称/版本/错误等低信任字段复用terminalText；布局换行与JSON原始身份保留。缓存失效任务不得发布或写基线，刷新失败保留旧成功及错误。

升级捕获/分析/清理独立监督，不借普通队列做清理准入。以上预算只可降低，不承诺跨进程总量、硬实时、RSS、原子快照或OS隔离。入口与语法矩阵见[维护指南](maintaining.md#维护入口与语法覆盖)。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test -- --test-reporter=tap > /tmp/dsc-tests.tap
npm run check
npm run test:issues -- /tmp/dsc-issues
node tools/update-current-state.mjs --test-summary /tmp/dsc-tests.tap
node tools/doc-check.mjs --test-summary /tmp/dsc-tests.tap
node plugin/scripts/prepublish-check.mjs
node tools/meta-check.mjs --json
```

`test:issues` 的官方源码摘要、复用变量和同包验收见[维护指南](maintaining.md#维护入口与语法覆盖)。计数取成功 TAP，发布前门禁只做本地检查。

`meta-check` 默认查 GitHub 和 npm，可用 `--github` 或 `--npm` 单查。任何请求来源失败或 npm README 缺失时退出 3，保留成功结果。取数齐全时，错误退出 1，只有提示或全部一致退出 0。

## 升级预检与有限批量

```sh
node bin/compat-check.mjs --nm <profile或node_modules> --dsh-version 0.2.2-rc.5 --upgrade-to 0.3.0-rc.2 --json
node bin/compat-check.mjs --nm <profile或node_modules> --dsh-version 0.3.0-rc.2 --upgrade-to 0.2.2-rc.5 --json
node tools/static-batch.mjs --manifest test/fixtures/static-batch.json > batch.json
node tools/static-batch.mjs --manifest test/fixtures/static-batch.json --previous batch.json
```

预检用同一快照分别确定两端实际选用的副本。副本不同时先查 `limitations`，差异也可能来自插件代码。0/1/2表示无/非致命/致命新增或变重风险，3表示无法预检。不接受quiet、probe/启动、规则/目录覆盖、基线或issue-report参数；可带无操作的no-baseline。捕获256MiB/单文件8MiB/50000项/32层/10秒，分析10秒/512+64MiB（含根规则8MiB读取/解析），清理独立10秒；清理失败不能成功。

固定批量只扫本地包，无执行/网络/probe/基线，manifest64KiB、1–16项；每项4096条目/32层/单文件2MiB/总16MiB/报告96KiB，worker10秒、整批60秒、512+64MiB。指纹对有序POSIX路径、字节数和文件摘要的紧凑JSON取SHA-256，不含空目录/模式，不是签名。`--hash <目录>`计算指纹；合成清单预期exit2，总码3表示至少一项工具错误。previous须重扫同一manifest且工具/规则/目录身份相容；作者门禁见[作者CI](author-ci.md)。

## 面板与报告核实

“下一步”按类别和状态给出可核实的操作。筛选、折叠和分页保留完整导出，无可比基线时中性提示。分享前预览目标、时间、缓存、覆盖及包内位置，并核对隐私。原始源码、日志、probe 和基线留在本地。

市场安装/恢复另见[上游复验](upstream-verification.md)：兼容检查无发现不证明市场操作成功，磁盘写入也不代替HTTP完成或激活。

## 工程与真实集成

```sh
node tools/engineering-check.mjs
DSC_SLOW=1 node --test test/engineering-live.test.mjs test/profile-lock.test.mjs test/owned-process.test.mjs test/debugger.test.mjs
DSC_ACCEPTANCE_DSH_VERSION=0.3.0-rc.2 DSC_REQUIRE_RC2_UI=1 node tools/rc2-live.mjs
```

真实集成需可信DSH/pnpm、Chrome（DSC_CHROME可指定）及相应网络/执行授权；账户/模型另取授权。只清理自有目录/PID组，不按进程名清场；Darwin负例缺编译器时跳过不算验收。`DSC_EXECUTION_DIAGNOSTICS=<私有目录>`可保留有界启动诊断，不导出argv/env或stderr正文，分享前仍需预览。

基础驱动以 `DSC_RC2_ARTIFACT` 指定 tgz。完整 UI 还需 `DSC_RC2_ARTIFACT_RECEIPT`，见[同一制品发布核对](maintaining.md#同一制品发布核对)。真实插件队列见[维护指南](maintaining.md#真实插件回归)；版本/平台及原始证据身份见[current-state](current-state.json)。
