# 插件作者 CI

用本分支的 **0.2.9** 源码工具检查准备交付的插件目录。检查器离线复制一次，逐版分析同一份代码，不安装或执行目标，不读用户 profile、不写基线。通过只表示满足所选策略。

在检查器仓库根目录安装依赖，替换下方的 `./dist-plugin`。目录须含交付代码和 `package.json`，写明第三方 npm 包名、精确版本及对象形式的 `dsh`。不要把开发用 `node_modules` 或输出报告放进待扫目录。链接和特殊文件会被拒绝。

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tools/author-ci.mjs --package ./dist-plugin > compatibility.json
node tools/author-ci.mjs --report compatibility.json --format html > compatibility.html
```

默认矩阵包含已认证的 `0.2.0-rc.2`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.5`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3`。静态检查可用 Node 22.19.0。用 `--versions` 选择子集，未知、重复或超过 10 个版本退出 3。

```sh
node tools/author-ci.mjs --package ./dist-plugin --versions 0.3.0-rc.2,0.3.0-rc.3
```

## 门禁策略

默认阻断所有发现、覆盖不足和无已验证调用。工具错误、提取不完整或结论未知始终阻断。可将默认策略另存为 `policy.json`，调整后用 `--policy policy.json` 指定。

```json
{
  "schemaVersion": 1,
  "mode": "all",
  "severities": ["fatal", "feature-dead", "degraded"],
  "certainties": ["certain", "suspected"],
  "requireCompleteCoverage": true,
  "allowVacuous": false
}
```

发现须同时命中严重度和确定性才触发策略。`mode` 改为 `new` 时还须指定 `--previous reviewed.json`。新旧报告须包名、工具版本、规则与目录摘要、DSH 版本集合一致，允许插件版本和源码变化。

`new` 逐项抵扣旧发现，匹配类别、服务、方法、位置、严重度和确定性。位置移动、等级变化或多出同类发现都会重新计入。原始风险和当前覆盖限制仍在报告中。九版报告可单独回放，十版比较须另审十版基线。

## 输出和退出码

标准输出仅含所选格式。默认 JSON（`plugin-compat-check/author-ci`，schema 1）保留逐版身份、报告和 `cells[].kernelExitCode`。进程返回 `gate.exitCode`，可能与内核判定不同。

| 退出码 | 含义 |
|---|---|
| 0 | 满足策略 |
| 1 | 非致命发现触发策略，或未知、提取与覆盖问题阻断 |
| 2 | 命中策略的 fatal 发现 |
| 3 | 输入、身份、版本、预算或工具错误，优先级最高 |

`--report` 只配合 `--format html` 使用。离线 HTML 转义展示文本，结构校验后沿用旧退出码，不重新评分。坏输入返回错误页及 3。无效策略的错误 JSON 保留最后有效策略和错误原因。后续比较请保留完整 JSON。

扫描时也可选 `--format sarif` 或 `--format junit`。SARIF 2.1.0 保留逐版规则、身份及真实位置，上传前核对构建目录与仓库的路径映射。JUnit 按版本显示策略失败或错误。

## 资源与身份

目录 SHA-256 根据排序后的包内路径、字节数和文件摘要计算。tgz 须另核摘要。快照不具原子性，检测到并发改写即拒绝。

| 资源 | 上限 |
|---|---|
| 快照 | 4096 项、32 层、单文件 2 MiB、合计 16 MiB、10 秒。`package.json` 64 KiB |
| 矩阵 | 9 版共用 30 秒，worker 代际内存预算 512+64 MiB |
| 策略 / 单版紧凑报告 | 64 KiB / 2 MiB |
| JSON、HTML、SARIF、JUnit 及旧报告输入 | 每份 8 MiB，按 UTF-8 字节计。输出含末尾换行，任一格式超限退出 3 |

作者快照遇超大文件退出 3。[普通检查](guide.md#日常检查与源码交付)可返回部分报告。

2026-12-18 在 macOS、Node 26.15.0 上用 200 个不同调用实测。默认十版耗时 303 ms，显式十版 225 ms，结果一致。JSON、SARIF、JUnit、HTML 分别为 4,858,349、4,842,555、4,097,929、7,492,413 字节。1,500 个调用超出预算，退出 3。

## CI接入

将[示例](../examples/author-ci.yml)复制到作者仓库的 `.github/workflows/author-ci.yml`。

1. 手动触发，`tool_ref` 填已审查的公开提交完整 40 位 SHA。示例显式要求十版及 HTML 回放，0.2.8 仅支持九版，会退出 3。
2. 调整构建和 `SELECTED_PACKAGE`（默认 `dist-plugin`）。作者构建会运行自身脚本，扫描后若重建须重验。
3. 归档一次扫描的 JSON、stderr 和退出码，再由同一 JSON 生成 HTML。回放码不一致按 3 阻断，失败也上传证据，保留 7 天。

示例仅用 `workflow_dispatch` 和 `contents: read`，Actions 固定提交，检出不保存凭据，工具按锁文件安装并禁用生命周期脚本。保护策略和基线，避免由待审 PR 自行放宽门禁。分享前核对包名、路径及业务说明，不执行报告中的命令。
