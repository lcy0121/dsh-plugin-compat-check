# dsh-plugin-compat-check

检查**已安装的DSH插件**与目标版本的兼容性，提供源码位置、依据和覆盖限制。声明放行、激活或无发现不等于业务正常。[Star ⭐](https://github.com/lcy0121/dsh-plugin-compat-check)

**简体中文** | [English](README.en.md) | [한국어](README.ko.md)

## 快速开始

1. [构建](plugin/README.md#从源码构建安装)或核验 **0.2.8** 的完整 tgz，在归档所在目录安装。桌面版请先打开应用一次并完全退出，再用自带的 `dsh` 运行下方命令。若通过 npm 安装了 DSH，先确认 `pnpm --version` 可用，再将 `desktop` 换成 `web` 或其他已启用 Web 界面的配置名。

   ```sh
   dsh plugin --profile desktop add "file:$PWD/dsh-plugin-compat-check-0.2.8.tgz"
   ```

2. 重新打开桌面应用，或运行 `dsh web`（使用第 1 步的配置名）。在 DSH 0.3.0-rc.2 点击侧栏 **插件 → 兼容性**。旧版从左下角「更多」或头像打开 **设置 → 内置插件 → 兼容性**。
3. 等待检查完成，查看页首的插件总数和「不兼容」「部分可用」「未知」「可用」数量。展开一个插件即可查看依据和覆盖限制。

## 版本与入口

本地版本 **0.2.8** 新增 DSH 0.3.0-rc.2 支持。兼容性页会跳过超过 2 MiB 的单个源码文件，继续检查其余文件和插件。展开该插件的「覆盖限制」可见路径、实际字节数和上限。部分报告可从缓存查看，基线保留上次完整结果。

已认证精确目录仅 **0.2.0-rc.2、0.2.1-rc.2、0.2.1-rc.3、0.2.1-rc.5、0.2.2-rc.1、0.2.2-rc.2、0.2.2-rc.3、0.2.2-rc.5、0.3.0-rc.2**。插件要求 Node `^22.19.0 || >=24`，声明宿主 `>=0.2.0-rc.2`。DSH 0.3.0-rc.2 自身要求 Node `^24.22.3 || >=26.13.1`。最低版本不认证未来宿主。

npm 插件提供面板、详情/角标、`compat_check` 和 skill。CLI、安装检查、批量、作者 CI 和健康执行器从仓库运行。npm 包没有 CLI bin。详见[验收与发行回执](docs/current-state.json)及[上游入口核验](docs/upstream-verification.md)。

## 安装与使用

使用新版侧栏请按[快速开始](#快速开始)安装本地包。要从 npm 安装，先用 `npm view dsh-plugin-compat-check version` 核对公开版本。若显示 0.2.7，该版使用旧设置页，精确目录截至 DSH 0.2.2-rc.5。命令里的配置名按上文选择。

```sh
dsh plugin --profile desktop add dsh-plugin-compat-check
```

也可让 Agent 调用 `compat_check`。面板支持中英韩。只有能确认包归属时，插件详情和角标才显示结论。

### 界面各板块怎么用

界面默认跟随宿主，未知语言回退英文。语言偏好只存本机，切换保留筛选、草稿及原始证据。

| 板块 | 操作 |
|---|---|
| 主结果 | 核对目标、时间/缓存及目录，重新检查、搜索/筛选并展开发现。故障报告先预览再复制，保留覆盖限制和未认证提示。 |
| 依赖关系与潜在影响 | 展开服务依赖、候选提供者和路径；声明/loader状态不证明实际提供或故障传播。 |
| 发现的人工处置 | 从发现定位编辑区，填写状态和依据并显式保存；可返回对应发现。 |
| 升级前兼容性预检（静态） | 输入精确目标版本运行比较，不安装或升级宿主。 |
| 高级工具 | 按需加载处置归档、保存/对照历史报告或导入健康JSON；不自动执行、采集或上传。 |
| 页尾检查信息 | 查看工具版本、采样与对象来源。 |

辅助区默认收起，明细每页50项、窄表横滚，筛选不裁完整导出。遇到 401 请重开宿主登录入口，勿分享登录 URL 或 Cookie。

### 人工处置与历史记录

填写处置状态和依据后保存。源码、目标或证据变化须重审，重载前保存或复制草稿。人工记录独立于判定和基线。

归档先备份。历史快照须显式保存，比较时选两份。容量和身份规则见[指南](docs/guide.md#人工处置归档与本地历史报告)。

## 界面示例

0.2.7 中文兼容性页，DSH 0.2.2-rc.5。截图取自 2026-11-23 的 Linux CI 合成样本。

![兼容性页的结果分布与覆盖限制](plugin/assets/compat-overview-zh-0.2.7.png)

## 仓库CLI

在 0.2.8 源码根目录运行。下文以默认位置的 `desktop` 为例，请改为实际 profile 路径。

```sh
npm ci --ignore-scripts
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.3.0-rc.2 --no-baseline
```

| 选项 | 作用 |
|---|---|
| `--nm <dir>` | profile或node_modules，必需 |
| `--dsh-version <v>` | 目标DSH；预检时为当前版本 |
| `--upgrade-to <v>` | 升级预检的目标精确版本 |
| `--probe <json>` / `--probe-boot` | 读取观测 / 经授权启动临时宿主 |
| `--json` / `--quiet` | 完整JSON / 总结行 |
| `--no-baseline` / `--dry-run` | 禁读写基线 / 比较但不写 |
| `--baseline-file <path>` | 自定义基线路径 |
| `--issue-report` | 生成供预览分享的Markdown |
| `--rules <json>` / `--catalog <json>` | 覆盖规则 / 参考目录 |
| `--help` / `--version` | 完整帮助 / 工具版本 |

普通静态检查不执行目标或联网，默认写自身基线；不完整扫描不推进，坏原件保留。probe-boot、安装检查及健康run会执行目标，须相应授权；私有profile不是OS沙箱。

## 升级预检与验证

调用 `compat_check({"upgradeTo":"0.3.0-rc.2"})` 会从宿主取得当前版本，返回 `upgradePreview`。仓库 CLI 用两个精确版本指定比较方向。

```sh
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.2.2-rc.5 --upgrade-to 0.3.0-rc.2 --json
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.3.0-rc.2 --upgrade-to 0.2.2-rc.5 --json
```

九个登记版本可任意比较；未知版本退出3。预检只静态比较同组私有字节，不借probe、豁免或普通基线。预检0/1/2为无/非致命/致命新增或变重风险，3为无法预检；0仍可有旧风险。普通退出码为**0未发现冲突、1部分可用或未知、2不兼容、3工具/输入错误**。

Windows 实机和一般业务行为须独立验收。详见[Plan](docs/Plan.md)、[使用指南](docs/guide.md)、[维护流程](docs/maintaining.md)、[作者CI](docs/author-ci.md)、[规则](rules/README.md)与[skill](skill/README.md)。

## License

[MIT](LICENSE) · [第三方依赖与许可证](THIRD_PARTY_NOTICES.md)。
