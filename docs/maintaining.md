# 维护指南

**0.2.9** · [使用指南](guide.md) · [作者 CI](author-ci.md) · [开发约定与待办](Plan.md) · [分版验收及发行回执](current-state.json)

## 维护入口与语法覆盖

在仓库根目录运行。将结果放在仓库外或忽略目录，避免输出参与源码摘要。

```sh
work="$(mktemp -d)"
npm ci --ignore-scripts --no-audit --no-fund
npm test -- --test-reporter=tap > "$work/tests.tap"
# 更新统计时才执行下一行，须先确认测试成功
# node tools/update-current-state.mjs --test-summary "$work/tests.tap"
npm run check
node tools/doc-check.mjs --test-summary "$work/tests.tap"
npm run test:issues -- "$work/issues"
```

- `npm run check` 离线核格式、生成文件、文档、版本、链接、许可证、语法矩阵和目录登记。完整测试另跑。统计包含跳过项，历次回执保留原日期。
- `test:issues` 必跑 [#7–#10](#用户issue修订与回归) 和九版官方 JSON/schema 校验器。`tools/issue-regression.mjs` 按审查记录的 URL 与 SHA-256 获取缺少的归档，来源不符或有跳过项即失败。可设以下变量复用归档。

| DSH | 源码归档变量 |
|---|---|
| 0.2.1-rc.5 | `DSC_HOST_SOURCE_ARCHIVE` |
| 0.2.2-rc.1 | `DSC_RC22_SOURCE_ARCHIVE` |
| 0.2.2-rc.2 | `DSC_RC22_2_SOURCE_ARCHIVE` |
| 0.2.2-rc.3 | `DSC_RC22_3_SOURCE_ARCHIVE` |
| 0.2.2-rc.5 | `DSC_RC22_5_SOURCE_ARCHIVE` |
| 0.3.0-rc.2 | `DSC_RC30_2_SOURCE_ARCHIVE` |
| 0.3.0-rc.3 | `DSC_RC30_3_SOURCE_ARCHIVE` |
| 0.3.0-rc.4 | `DSC_RC30_4_SOURCE_ARCHIVE` |
| 0.3.0-rc.5 | `DSC_RC30_5_SOURCE_ARCHIVE` |

### 按改动选择回归

| 改动 | 入口与核对项 |
|---|---|
| 宿主 | `plugin/index.js` 管加载与资源，`plugin/lib/host-*.js` 管报告、HTTP、处置、预检和历史。卸载须取消任务、清理绑定，缓存不授予保存权限 |
| 分析 | `lib/*.mjs` 共用契约和判定。`tools/syntax-matrix.mjs` 运行[语法矩阵](../test/fixtures/syntax-matrix.json)，按支持、推断、弃权、排除核包名、调用及跨度、诊断和确定性 |
| 客户端 | 改 `plugin/src/` 下的 `client.jsx`、面板、组件和样式，再运行 `npm run build:client` 与 `npm run check:client`。不要手改 `plugin/lib/client.js` |
| UI 组件 | 使用宿主 React，Tailwind 禁 preflight，样式限 `.dsc-ui`。同步[来源和许可](../plugin/src/components/ui/PROVENANCE.md)，复验三槽位、共享订阅、显隐、迟到响应、主题、键盘和窄屏 |
| 中英韩 | 更新 `plugin/src/i18n/{zh,en,ko}.json`、ARIA 与测试。保留原文键和 `{pN}` 次数。切换语言须保留编辑器、草稿与焦点。只译固定模板、状态及建议，保留原始发现、用户依据、命令和 JSON |

`prepack` 同步 skill、三份启动契约、客户端和内核。内核重导出共用契约。`tools/owned-package-source.mjs` 核对清单、锁和构建依赖，在私有副本打包，不改源码客户端或向运行包注入工具链。增删模块须复验独立 tgz、worker 及普通和升级工具调用。更新 Tailwind 或 `postcss-selector-parser` 覆盖版本（7.1.6）还须重建并[审计两套依赖](#依赖公告与ci供应链)。

### 复用同一安装包

准备好[自有宿主和 Chrome](guide.md#工程与真实集成)。本例使用上方 `work`，从干净检出构建一次。复验 CI 产物时直接将 `build` 指向解压后的目录，省略构建命令。

```sh
build="$work/build"
node tools/ci-ui018.mjs --build-only "$build"
export DSC_ACCEPTANCE_DSH_VERSION=0.3.0-rc.5
export DSC_RC2_ARTIFACT="$build/dsh-plugin-compat-check-0.2.9.tgz"
export DSC_RC2_ARTIFACT_RECEIPT="$build/summary.json"
export DSC_RC2_ARTIFACT_SHA256="$(node -p 'require(process.env.DSC_RC2_ARTIFACT_RECEIPT).artifact.sha256')"
node tools/ci-ui018.mjs "$work/ui"
```

`--build-only` 只记录构建。完整验收核对实际宿主、Git 提交及工作区状态、源码和归档 SHA-256，保存报告、日志、截图、`SHA256SUMS` 与清理结果。`ui018` 是沿用的脚本名。九项检查覆盖面板、布局与键盘、分页与导出、超时与草稿、HTTP 会话、采样预算、处置定位、本地历史及三语界面。

密集样本核第 123 条发现定位、间距、标签换行与完整导出。单独测定位须启用 hardening。保存快照需核对页面、元数据和请求的报告时间，每次只发一次 POST 并确认新记录。窄列用夹具。`tools/ui018-performance.mjs` 只测 1000 个合成插件的 hook 树，浏览器性能另验。

开发分支推送只跑 0.3.0-rc.5 的 Linux 宿主集成。PR、`main`、标签和手动运行覆盖[全部十二版](../tools/acceptance-target.mjs)。0.2.1-rc.5、四个 0.2.2 版本及 0.3.0-rc.2 至 rc.5 使用同一 CI 归档。0.2.1-rc.3 独立打包并跑完整 UI。0.2.0-rc.2 和 0.2.1-rc.2 保留各自集成检查。显式目标与实际宿主不符或缺必需浏览器时失败。

## 同一制品发布核对

1. 以 `lib/version.mjs` 为准，同步清单、锁文件、README、skill 和示例。完成[源码检查](#维护入口与语法覆盖)后运行 `node plugin/scripts/prepublish-check.mjs`。该命令重新运行全量测试和文档检查，不发布。可设 `DSC_TEST_TAP` 保留完整 TAP 与 stderr。
2. 核对发布提交的全部 Actions，确认十二版宿主集成通过。下载 `candidate-package` 中的 tgz 和 `summary.json`，在匹配的检出上[复用归档](#复用同一安装包)完成 macOS 九项 UI、鉴权、清理与[升级回滚](#028-适配-dsh-030-rc2)。核对 Linux 同包回执。
3. 获得发布授权后，将已验收的 tgz 发布到 npm。GitHub Release 的 tag 指向同一提交，附件使用相同归档、`SHA256SUMS` 和注明范围的回执。包内文档、清单或 skill 改动后须重建重验。
4. 复核 tag、附件摘要、npm 版本、integrity、shasum 及实际公共安装，再将日期、提交和归档写入[发行记录](current-state.json)。回执提交不移动已发布 tag。测试样包的摘要只标识该次验收。

`node tools/meta-check.mjs --json` 只读查询 GitHub 与 npm，可加 `--github` 或 `--npm` 单查。任一请求来源失败或 npm README 缺失时保留成功结果并退出 3。数据齐全时有错误退出 1，仅提示或一致退出 0。npm 描述与关键词随包更新，dist-tags 表示渠道，GitHub 简介与 topics 单独维护。

## Bash 参数与回放

在下节的解包目录运行 `node --input-type=module - native bash < /仓库路径/tools/rc30-pwsh.mjs`，再换用 `ptc`。rc.3 至 rc.5 共 42 例。模型声明要求命令和说明。有效输入均通过，缺命令、说明为空串、空白、null 或数字均被拒。[rc.4 起](https://github.com/deepseek-ai/deepseek-harness/commit/8cf7820f06dc0df0ef9372864fb1fac4450551ba)一次性 Bash 可省略说明，外层 run_code 仍须提供说明。

给终端展示脚本追加 `bash` 回放 12 例。rc.4、rc.5 无说明时仅凭绝对 cwd 识别一次性结果，缺失或相对路径不推断退出状态。直接后台任务卡片未显示编号或退出码。

## pwsh 参数核验

2026-12-24 核对 [rc.4](../rules/dsh-0.3.0-rc.4-review.json) 和 [rc.5](../rules/dsh-0.3.0-rc.5-review.json)。两版宿主与客户端的生成目录及语义规则引用的源码均与 rc.3 一致。npm 与各自 macOS arm64 Desktop ASAR 的 pwsh 入口逐字节一致。

在隔离目录用 Node 26.15.1 加载桌面包内的 Cordis、Native、PTC 和本地 PowerShell 7.5.4，以临时会话运行 `Write-Output 321`。两条路径各测七组输入。模型声明要求 `command` 和 `description`，PTC 外层仍要求 `code` 和 `description`。

| 一次性 pwsh 参数 | rc.4 | rc.5 |
| --- | --- | --- |
| 有效命令和说明 | 输出 321 | 输出 321 |
| 省略说明 | 拒绝 | 输出 321 |
| 空串、纯空白、null、数字或缺命令 | 拒绝 | 拒绝 |

复验时在对应版本的隔离 `app.asar` 解包目录 `dsh/` 下，将 PowerShell 加入 PATH，执行 `node --input-type=module - native < /仓库路径/tools/rc30-pwsh.mjs`，再将 `native` 换成 `ptc`。脚本见 [rc30-pwsh.mjs](../tools/rc30-pwsh.mjs)。

将序列化后的参数交给工具的 `presentCall` 和 `presentResult` 回放。省略说明时仅 rc.5 返回终端卡片。空串和空白在两版都能生成卡片，执行仍会拒绝。先核对当前注册表是否提供一次性 pwsh，再判断参数错误。此结论不适用于持久 shell 或 `compat_check`。后台任务展示另见下节。

## rc.5 终端状态展示

[复验脚本](../tools/rc30-shell-display.mjs)使用 [rc.5 Desktop](../rules/dsh-0.3.0-rc.5-review.json) 的原生工具、任务服务和客户端组件。Bash 与 pwsh 各运行四条不带说明的命令。每次先挂载运行中的行，再更新结果。另将结果序列化后重新挂载，核对历史展示。共 8 次执行、16 次展示。使用 jsdom 和临时会话，覆盖展开的卡片，未经过 Electron 窗口或会话存储。

| 场景 | 两种工具的实时更新与回放 |
| --- | --- |
| 正常结束 | 显示完成，目录提示与结果记录的绝对 cwd 匹配 |
| 退出码 3 | 显示失败和退出码 3 |
| 直接后台运行 | 返回任务编号，展开的命令卡片未显示编号，无完成提示或退出码 |
| 前台超时转后台 | 保留 READY 输出及任务编号，无完成提示或退出码 |

[上游修复](https://github.com/deepseek-ai/deepseek-harness/commit/258e1bd9cdfe26fd8b0325ea4d0812ee2c4891c2)在超时转后台路径生效。直接后台运行时编号不可见是宿主卡片的展示限制，不能据此判断任务启动失败。

复验时将 PowerShell 7.5.4 加入 PATH。用 Node 26.15.1，在仓库根目录执行以下命令。第二个参数是独立依赖目录。

```sh
npm install --prefix tmp/rc5-view --ignore-scripts react@19.3.1 react-dom@19.3.1 jsdom@26.1.0
node tools/rc30-shell-display.mjs /解包目录/dsh tmp/rc5-view
```

## 0.2.9 适配 DSH 0.3.0-rc.3 至 rc.5

用 Node 24.22.3 逐版设置 `DSC_ACCEPTANCE_DSH_VERSION`，按[同包步骤](#复用同一安装包)复验。十二版预检覆盖 132 个方向。按[归档摘要](current-state.json)区分各轮验收。

2026-12-25 复验使用 0f8725a1…b8e28973。macOS 两种宿主跑 Chrome，Debian 13 npm 验 HTTP。并发时归档列表与处置保存超时，单独复验见记录。早期 rc.3 快照冲突和 Debian rc.4 恢复会话输入变化均通过独立复测。市场首屏须先处理预览说明，再判断业务控件。

## 0.2.8 适配 DSH 0.3.0-rc.2

[来源审查](../rules/dsh-0.3.0-rc.2-review.json)分别固定官方源码、npm、Desktop ASAR 和双端签名。[语义审查](../rules/dsh-0.3.0-rc.2-semantics-review.json)记录 `agent-loop.agents` 从拒绝到忽略等变化。五个 Alpha 和 rc.1 只作差分。当时九版静态样本覆盖 72 个有向版本对，未登记版本预检退出 3。

- **宿主和界面**。沿 PATH 核实实际载体。自 0.2.3-alpha.2 起要求 Node `^24.22.3 || >=26.13.1`。用宿主 React 19 验侧栏「插件 → 兼容性」唯一入口与重载，旧版保留设置入口。分别核对[会话和拒绝路径](guide.md#本地http边界)。
- **工具和 skill**。`ToolStep.capture` 捕获当步声明，`tools.execute` 执行。Native 直接调用，PTC 通过 `run_code`。两条路径均验普通检查、预检、参数、错误、取消、卸载及恢复，另核 skill 列表与读取。
- **加载**。在 0.3.0-rc.2 运行 `node tools/rc30-loading.mjs`，按 Cordis 4.2 和 Loader/Include 1.2 对照同名副本。路径与版本取样本自身的加载地址，管理页条目 ID 只证实归属。证据不足保留限制。
- **升级与回滚**。设置[同包变量](#复用同一安装包)，准备 0.2.8 的公开归档。分别在 0.3.0-rc.2 至 rc.5 和 0.2.2-rc.5 运行 `node tools/rc30-package-cycle.mjs /绝对路径/previous.tgz`。脚本核对两包摘要，验安装、启停、双向预检、回滚与移除。第二个临时 profile 挂载同一已安装路径，先建立完整基线，再加入 2,097,153 字节的源码，核对提示、缓存和基线原始字节。

[2026-12-14 回执](current-state.json)记录提交 `107127a` 的测试样包。0.3.0-rc.2 覆盖 macOS Desktop、macOS 和 Debian 13 npm，0.2.2-rc.5 覆盖后两种 npm 宿主。五组均通过九项 UI 和大文件回归。Linux 旧版宿主曾在保存时返回 409，独立复验通过，原因未定。检查器自检仍可能因动态导入返回部分报告。Windows 与用户现场须另验。

## 真实插件回归

每版独立固定目录、制品、源码摘要和预期。先封存静态预测，再启动自有宿主。在 `appReady` 后、启动 Chrome 与执行业务动作前保存服务观测。不得按业务答案调整规则或反填观测。

| DSH 与清单 | 每轮样本 |
|---|---|
| 0.3.0 [rc.2](../tools/real-regression-manifest-rc30-2.json)、[rc.3](../tools/real-regression-manifest-rc30-3.json)、[rc.4](../tools/real-regression-manifest-rc30-4.json)、[rc.5](../tools/real-regression-manifest-rc30-5.json) | 4 包 21 项。`dsh-better-sidebar` 0.34.1 和 0.35.1 分别 2、6 项，`dshmarket` 1.88.2 共 10 项，`dsh-global-todo` 0.13.2 共 3 项 |
| 0.2.1 [rc.2](../tools/real-regression-manifest.json)、[rc.3](../tools/real-regression-manifest-rc3.json)、[rc.5](../tools/real-regression-manifest-rc5.json) 和 0.2.2 [rc.1](../tools/real-regression-manifest-rc22.json)、[rc.2](../tools/real-regression-manifest-rc22-2.json)、[rc.3](../tools/real-regression-manifest-rc22-3.json)、[rc.5](../tools/real-regression-manifest-rc22-5.json) | 各 5 包 24 项。编辑器 0.26.1 和 0.28.0、市场 1.66.37、`dsh-pomodoro` 0.5.5、Todo 0.13.2 |

0.3.0-rc.2 至 rc.5 另验旧编辑器两版、旧市场与番茄钟因版本声明拒装。确认未启用豁免、配置未变、模块未安装。拒装单列，不计入业务评分。旧宿主的动态 patch 覆盖限制和编辑器两次 HTTP 405 自然故障保留。

经授权使用真实下载和执行环境。显式选宿主版本，默认两轮，最多两轮。完整回放用证据根目录。回放单个队列还须指定 `--suite`。

```sh
export DSC_ACCEPTANCE_DSH_VERSION=0.3.0-rc.5
out="$(mktemp -d)"
node tools/real-regression.mjs --live --repeat 2 --out-dir "$out"
node tools/real-regression.mjs --replay "$out"
node tools/business-gate.mjs "$DSC_ACCEPTANCE_DSH_VERSION" "$out" > "$out/business-verification.json"
```

- 最后一条命令仅用于 0.3.0-rc.3 至 rc.5。每版两轮，独立核对 8 次拒装，须检出 18 次注入故障，24 次正常或恢复无误报。退出 0 通过、1 评分失败、3 证据无效。将输出导入面板「业务验证」。
- 仅在隔离目录写入。保存及重载后核对编码、BOM、换行和字节，备注和收藏核对变更及重载控件，待办核对两次落盘和重载列表。请求成功不能代替写入验证。番茄钟另核本地状态和重载。
- 完整回放核文件摘要、样本身份、时序及动作标签。旧索引只覆盖已记录队列。静态与服务观测、自然与注入故障、误报漏报及驱动错误分列，保留 `clientVerified: false`。重复轮次和服务观测子集不增加独立样本数。
- 固定回归退出 0 表示重现预期，1 为业务或证据不符，3 为驱动错误。独立评分可用 `node tools/business-labels.mjs --live --suite holdout-todo --observe-services --out-dir "$work/todo" --json`。在 0.2.2-rc.5 可换 `holdout-pomodoro`。评分存在误报、漏报或未计分项时退出 1。
- 每队列 10 分钟、清理宽限 15 秒、证据最多 64 文件。只清理自有资源，停止未确认即失败。固定队列无需账户、模型或用户文件。`sidebar-model` 须另获授权，关闭工具，不重试或生成标题，两次首步各限 256 token，不进默认 CI。

[往期验收](current-state.json)保留静态漏报，固定样本不能推算生态准确率。

## API目录候选审查

只认证 `lib/contracts.mjs` 的 `CATALOG_REFERENCES` 登记的精确版本与字节。最低版本、文件名、邻近目录或空差分均不足以认证。

1. 固定官方来源、渠道、日期、版本、架构、包和 `app.asar` 摘要。审查者确认真实性。提取器只读代码文本，不执行宿主或插件。使用私有新目录，保留已登记目录。
2. 以下例对照 0.2.2-rc.5 与 0.3.0-rc.2。数量或格式异常须查明并补回归。

```sh
review="$(mktemp -d)"
asar='/绝对路径/目标版本/app.asar'
candidate="$review/catalog.json"
shasum -a 256 "$asar" > "$review/app-asar.sha256"
python3 -I tools/catalog/extract-host-api.py "$asar" "$candidate"
node tools/catalog-review.mjs --before rules/dsh-api-catalog-0.2.2-rc.5.json --candidate "$candidate" --asar "$asar" --json > "$review/review.json"
```

3. 核对重新提取的 `_dshVersion`、双端 `_source`、`_sourceSha256` 和方法，检查两份摘要及排序后的增删。宿主路径从 0.2.3-alpha.3 起由 `dsh-tool-cordis` 改为 `dsh-cordis-host-runner`。退出 0 仅表示 `sourceVerified`，语义与集成待审，`certification` 为 `not-granted`。退出 3 需排查参数、来源、内容、资源或提取错误。
4. 人工核签名、生命周期、权限、分端和注入条件。用目标平台独立 profile 和 Chrome 验激活、双端调用、HTTP、DOM、恢复、身份及清理。记录审查者、日期、范围和限制，分享前核对隐私。
5. 通过后同步目录、登记、选择策略、`SUPPORTED_PREVIEW_VERSIONS`、契约与文档。`npm run check:catalogs` 核对字节、范围和语义结构，不自动扩展认证。保留旧目录及回退路径，回滚须复验警告和拒绝行为。

输入限每份 JSON 2 MiB、ASAR 4 GiB、头 8 MiB、三个选定 packed 条目各 8 MiB。拒绝链接、FIFO、特殊文件和越界。Python 隔离进程限 10 秒、输出 1 MiB，退出后清理临时目录。前后身份核验不提供原子快照或签名。

## 参数语义基线维护

`rules/severity.json` 的 `apiSemantics` 独立登记十一版，[版本范围和规则](guide.md#参数与生命周期语义)受 `lib/api-semantics.mjs` 的 `SEMANTIC_VERSIONS` 约束。锁定官方 tag 和归档，逐文件核摘要、公开契约、实现与行为。类型、枚举、弃用与所有权分开审查。

覆盖别名、改写、闭包副作用和跨版本正反例。`clearPreviousDraft` 仍受支持。更新指导副本，用同一 tgz 验 HTTP 与面板。静态夹具只放在自有 profile 内，保持未激活。提示不证明泄漏、移除或业务失败。

## 提取器与探针维护

- **入口**。宿主裸包按 Node ESM 条件和对象顺序解析 `exports`，不选 `types/browser/require`，限 128 节点、32 层。`exports`、ESM 与相对 patch 精确匹配，不补扩展名或 index。旧 main 和 CommonJS 按各自规则回退。嵌套清单限 64 KiB，共用源码预算。
- **补丁**。相对路径锚定原 patch 目录，按 insert、id 与已知分组合并，name 用于校验目标。rc.2 要按 profile 顺序合成跨层覆盖，只分析生效的挂载。普通业务配置不引入入口。表达式、别名、未知子树或不明包归属须保留限制。
- **路径**。支持无插值模板、先声明且无遮蔽或改写的词法 const 原始值与别名、拼接及常量模板。每文件限 200000 个 AST 节点、4096 个相对引用。每次求值限 128 节点、32 层、8192 个字符串单元。动态值、对象成员、参数、eval 或超限时弃权。
- **作用域**。按调用跨度区分 `require`。闭包写入隐式 require 或直接 eval 时撤回原生调用证明。区分具名类、静态块 var 及 TypeScript 参数属性、枚举和 namespace 遮蔽。路径可解析不代表 Context 或异步服务身份可靠。
- **服务声明**。仅提升已证明的最终导出。`inject` 的数组元素或对象自有键是服务名，`required/optional` 不作分组。调用须匹配包、端侧、作用域、别名和源码跨度。`provide` 不证明实际提供。
- **运行时**。探针只采样点名服务，不调用 getter，不保留属性值、凭据或用户内容。现代文件绑定 profile、DSH 和时间，有效期 24 小时，未来容差 5 分钟（含边界）。无效时撤回该文件的服务和加载证据，进程内观测独立判断。旧格式只认显式键。启动失败须清理自有资源。

修改后补行为正反例，复核[输入与并发预算](guide.md#日常检查与源码交付)。覆盖文件变化、非阻塞读取、淘汰及卸载取消、排队超时和恢复。终端低信任字段复用 `terminalText`，JSON 保留原始身份。诊断写入自有私有目录，敏感值守卫同时测真实命中与占位说明。

## 本地历史管理维护

`lib/review-archive.mjs` 复用活动处置的路径、锁和有界读取。归档恢复只进历史库，不覆盖当前状态。`lib/report-history-contract.mjs` 负责快照和比较，`lib/report-history.mjs` 负责落盘，共用 `lib/local-history-store.mjs` 的私有目录、不可覆盖对象与限额。摘要只用于损坏检测。

HTTP 入口为 `plugin/lib/host-history.js`，面板为 `plugin/src/panels/history.jsx`。变更时验证[归档与快照](guide.md#人工处置归档与本地历史报告)不改变处置容量、主报告和基线，保留编辑器、草稿、三语与窄屏深色截图。

## 依赖公告与CI供应链

```sh
npm run security:dependencies -- --output "$work/dependency-security.json"
node --test test/dependency-security.test.mjs
```

分别检查 `workspace-lock`（含开发、可选和 peer 依赖）与 `plugin-runtime`。先核对清单和锁文件根记录。插件无锁时在私有目录用公共 npm 解析运行依赖，禁用生命周期脚本，不写回源码。记录图来源及两份摘要。

固定查询公共 registry。退出 0 表示本次未发现公告，1 表示有公告，2 表示网络、npm、超时、结构、锁或证据错误。任何级别均阻断，不自动修复。每 npm 进程最多 120 秒，请求 45 秒且不重试，stdout、stderr 各限 4 MiB。每图至多保留 1000 项，文本字段截到 256 字符，去除控制字符及 URL 凭据和查询，不存原响应和 stderr。截断不影响阻断。

[测试](../.github/workflows/test.yml)与[静态批量](../.github/workflows/static-batch.yml)固定 Actions 完整提交，检出不保存凭据，限定权限与时长，禁 npm 缓存，证据保留 7 天。测试按 Node 22.19.0、24.22.3 分开报告，公告审计独立运行一次。静态批量手动触发。升级 Action 时核对官方提交、运行时与输入。市场安装和恢复另见[上游复验](upstream-verification.md)。

## 0.2.1-rc.5验收入口

```sh
DSC_ACCEPTANCE_DSH_VERSION=0.2.1-rc.5 DSC_REQUIRE_RC2_UI=1 node tools/rc2-live.mjs
```

基础入口验 HTTP、工具、声明、预检、精确语义、三槽位和导航恢复。完整 UI 按[同包步骤](#复用同一安装包)切换宿主版本。[rc.3 审查](../rules/dsh-0.2.1-rc.3-review.json)记录导航、空白会话复用及草稿策略。rc.5 另验 ACP stdout 的 JSON-RPC、stderr 目录诊断、MCP 能力和受控模型列表。只用私有配置、合成凭据及回环响应。无 resources 能力不请求资源，无凭据不请求模型列表。超时、失败回退和清理分别核对，不留对话正文。

## 用户issue修订与回归

0.2.3 用相同最小输入对照 `b188c79` 和修复源码，四项旧问题均复现并通过新行为。未执行用户插件。下表列 `test/<名称>.test.mjs` 的主要入口。

| 本仓库 issue | 修复边界 | 回归 |
|---|---|---|
| [#7](https://github.com/lcy0121/dsh-plugin-compat-check/issues/7) 状态写入 | 目录时间和无关 JSON 原子写入不使缓存失效。源码、清单、补丁和解析候选变化仍失效 | `identity-runtime-state`、`cache`、`input-lifecycle` |
| [#8](https://github.com/lcy0121/dsh-plugin-compat-check/issues/8) 签名遗漏 | 补 abstract 与 @Remote 共 126/126 个名称，宿主方法 291→417。目录缺项给出位置和限制，可靠完整运行时证据可证明缺失 | `catalog-signature-omissions`、`verdict-regressions`、`catalog-governance`、`probe-boot` |
| [#9](https://github.com/lcy0121/dsh-plugin-compat-check/issues/9) 工具 JSON | 可空字段显式 null，普通、缓存、失败和升级响应过严格 schema。特殊值、循环、访问器、稀疏数组及额外属性明确失败 | `tool-json`、`tool-host-validator`、`upgrade-host` |
| [#10](https://github.com/lcy0121/dsh-plugin-compat-check/issues/10) Windows 盘符与 UNC 路径 | 显式目标优先，绝对路径保留实际根，环境推断须由安装位置印证，冲突时停止推断 | `profile-target`、`cache`、`input-lifecycle` |

共用 CI 归档的九版宿主须提供 `issues023` 回执。在自有 profile 每 25 ms 原子写状态，同时调用无参工具、刷新页面，核对目标和缓存命中。预检须拒绝不稳定快照。停写后核对显式失败和升级结果。随宿主清理测试桥接和定时器。官方校验器只执行验过摘要的原始 TypeScript。现场确认另记。

## 0.2.4：0.2.2-rc.1来源、Cordis与工具迁移

[来源审查](../rules/dsh-0.2.2-rc.1-review.json)固定源码、npm、ASAR 和双端签名，修正泛型、转义装饰器、生成器及可选方法提取。Cordis 4.1 递归 entries 只认已知状态和可靠包映射。inject 返回 Fiber，dispose 保留接收者及旧函数兼容。Include 1.1 的 commit/journal/flush 和 patch 克隆只核契约。

Agent 选择执行器，executable 和 execute 共用准入集合并在 finally 释放。PTC 夹具经 run_code，限 TypeScript 默认函数体。ASAR 探针用 `DSC_RC22_HOST_PROBE=1`，可指定 `DSC_HOST_ASAR` 和 `DSC_HOST_ELECTRON`。五版历史见 `cdbed0e:docs/maintaining.md`。

## 0.2.2-rc.1语义与宿主验收

[独立语义审查](../rules/dsh-0.2.2-rc.1-semantics-review.json)覆盖草稿、timer、retain、reasoning、stateVersion 和固定 agent/request。动态返回、回调和 await 顺序保留限制。历史管理器与界面验收含持久化、apply/dispose、六种语言回退及编辑器保持。原始校验器用[固定归档](#维护入口与语法覆盖)复验。

## 0.2.5：rc.2与rc.3独立适配

[rc.2](../rules/dsh-0.2.2-rc.2-review.json)与[rc.3](../rules/dsh-0.2.2-rc.3-review.json)分别记录来源和运行布局。宿主为 108 服务/639 方法与 109/640，客户端均 8/46。[rc.2 语义](../rules/dsh-0.2.2-rc.2-semantics-review.json)和[rc.3 语义](../rules/dsh-0.2.2-rc.3-semantics-review.json)涵盖 Agent 所有权、Native/PTC、并发、Session.append、AttachmentError、MCP 和管理器迁移。

npm CLI 解析同路径 app-boot，Desktop 用自身 Electron/ASAR。管理器验 registry、git 和 file 更新，核启用失败、取消及 unexpected-package 回滚。rc.3 用合成 v3 归档验 owner 鉴权、持久化与卸载后 404，未启动 liveSession 或 Agent。七版矩阵及 Worktree 等迁移细节见 `1394bc9:docs/maintaining.md`。

## 0.2.6：rc.5适配

[来源](../rules/dsh-0.2.2-rc.5-review.json)固定 rc.4→rc.5 源码、npm 和 ASAR。[语义](../rules/dsh-0.2.2-rc.5-semantics-review.json)覆盖内容拒答与搜索路由。`node tools/liveshare-worker-acceptance.mjs` 只验 IPC ready 和断开退出。宿主、固定样本及八版作者 CI 见[历史回执](https://github.com/lcy0121/dsh-plugin-compat-check/blob/a688eb948ffbea68d045f3b0686051d4c9baa8fb/docs/current-state.json)。

## 0.2.7 大文件的部分报告

[28 个插件样本](https://github.com/lcy0121/dsh-plugin-compat-check/blob/88f39aad8ac29931bec8cfd6db0041f8a8b1c14a/docs/current-state.json)验证单文件 2 MiB 上限。回归须核部分报告可见、缓存命中、基线保护及文件缩小后重新分析。缓存复核源码、清单、补丁、控制输入与上次解析候选，避免每次刷新都重建源码图。详见[预算](guide.md#日常检查与源码交付)。
