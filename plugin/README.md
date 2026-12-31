# dsh-plugin-compat-check

**0.2.11** 检查已安装的 DSH 插件，定位可能失效的调用，并在升级前比较风险。支持 DSH 0.4.0-rc.2。[Star ⭐](https://github.com/lcy0121/dsh-plugin-compat-check)

**简体中文** | [English](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/README.en.md) | [한국어](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/README.ko.md)

## 快速开始

1. 桌面版先打开一次并完全退出，再用自带的 `dsh` 安装。npm 版 DSH 先确认 `pnpm --version` 可用，再将 `desktop` 换成 `web`。

   ```sh
   npm view dsh-plugin-compat-check@0.2.11 version &&
   dsh plugin --profile desktop add dsh-plugin-compat-check@0.2.11
   ```

2. 重新打开桌面应用或运行 `dsh web`。DSH 0.3.0-rc.2–rc.5 和 0.4.0-rc.1–rc.2 从侧栏进入 **插件 → 兼容性**。旧版从左下角「更多」或头像进入 **设置 → 内置插件 → 兼容性**。
3. 查看页首的插件总数和「不兼容」「部分可用」「未知」「可用」数量。展开插件可查看源码位置、判断依据和覆盖限制。

## 安装与使用

本地安装可[从源码构建](#从源码构建安装)或核验已有的完整 tgz。在文件所在目录运行，配置名与启动时一致。

```sh
dsh plugin --profile desktop add "file:$PWD/dsh-plugin-compat-check-0.2.11.tgz"
```

npm 包提供面板、`compat_check` 和 skill。详情与角标仅对归属明确的包显示结论。CLI、安装检查、批量扫描、作者 CI 和健康检查须从仓库运行。

面板跟随宿主语言（中、英、韩），其他语言回退英文。切换语言保留筛选、草稿和证据，偏好只存本机。

| 板块 | 用法 |
|---|---|
| 检查结果 | 核对版本、目录和缓存时间，筛选发现。分享前预览报告，保留覆盖限制。 |
| 依赖关系与潜在影响 | 查看服务、候选提供者与路径。声明和加载状态无法证明故障会传播。 |
| 发现的人工处置 | 从发现跳转，保存状态和依据后返回。 |
| 升级前兼容性预检（静态） | 输入精确版本，不安装或升级宿主。 |
| 历史记录 / 功能验证 | 在历史记录管理归档、比较快照，在功能验证离线导入健康检查或业务验证 JSON。 |
| 页尾 | 查看版本、采样和来源。 |

切页保留筛选和阅读位置。「查看原因与建议」清除筛选并定位首个待处理插件。明细每页 50 项，宽表可横滚，导出不受筛选影响。

**常见问题** · 内置 `chat` 预设可能隐藏 `compat_check`。遇到 `UNKNOWN_TOOL` 时，新建 `standard` 会话重试。401 请重新登录，403 核对本机同源和 owner 身份，503 检查鉴权服务。勿分享登录链接或 Cookie。

### 人工处置与历史记录

处置不改判定和基线。源码、目标或证据变化须重审。重载前保存或复制草稿，归档前备份。手动保存两份快照即可对照，见[容量与身份规则](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/guide.md#人工处置归档与本地历史报告)。

## 支持范围

已认证的 API 目录对应 **0.2.0-rc.2、0.2.1-rc.2、0.2.1-rc.3、0.2.1-rc.5、0.2.2-rc.1、0.2.2-rc.2、0.2.2-rc.3、0.2.2-rc.5、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4、0.3.0-rc.5、0.4.0-rc.1、0.4.0-rc.2**。

插件要求 Node `^22.19.0 || >=24`、DSH `>=0.2.0-rc.2`。DSH 0.3.0-rc.3–rc.5 和 0.4.0-rc.1–rc.2 自身要求 Node `^24.22.3 || >=26.13.1`。未登记版本仅提供参考目录，无法预检。

0.4.0-rc.2 与 rc.1 的 API 签名一致，但新建文本权限和会话分叉行为有变化。面板跳过大于 2 MiB 的单个源码文件，列出路径、字节数和上限。部分报告可缓存，基线保留上次完整结果。

声明通过、成功激活或无冲突都不能保证功能正常。Windows 需另验。见[验收与发行记录](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/current-state.json)和[上游核验](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/upstream-verification.md)。

**界面示例** · 0.2.8 中文面板，DSH 0.3.0-rc.2 中文宿主。2026-12-14，macOS Desktop 内置运行时，隔离测试数据。

![兼容性页的结果分布与覆盖限制](https://raw.githubusercontent.com/lcy0121/dsh-plugin-compat-check/main/plugin/assets/compat-overview-zh-0.2.8.png)

[人工处置](https://raw.githubusercontent.com/lcy0121/dsh-plugin-compat-check/main/plugin/assets/compat-review-0.2.8.png) · [升级预检](https://raw.githubusercontent.com/lcy0121/dsh-plugin-compat-check/main/plugin/assets/compat-upgrade-0.2.8.png) · [历史记录](https://raw.githubusercontent.com/lcy0121/dsh-plugin-compat-check/main/plugin/assets/compat-history-0.2.8.png)

## 从源码构建安装

在仓库根目录运行，再按[本地安装步骤](#安装与使用)安装。

```sh
npm ci --ignore-scripts
(cd plugin && npm pack --pack-destination ..)
```

`prepack` 打包 skill、契约、客户端、内核和许可证，`postpack` 清理暂存内核。直接复制 `plugin/` 或安装源码可能缺少内核。重新打包后需重新核验。

## 升级预检

让 Agent 调用 `compat_check({"upgradeTo":"0.4.0-rc.2"})`，以当前宿主为起点。结果见 `upgradePreview`，`report` 为 `null`。预检在上述十四版间静态比较同一份文件快照，不使用探针、豁免或普通基线。

退出码 0 表示风险未新增或加重，仍可能有旧风险。1 表示新增或加重的风险均非致命，2 表示含致命项，3 表示版本未登记或无法预检。

[使用指南](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/guide.md) · [作者 CI](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/author-ci.md) · [维护流程](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/maintaining.md) · [开发计划](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/docs/Plan.md)

## License

[MIT](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/LICENSE) · [第三方依赖与许可证](https://github.com/lcy0121/dsh-plugin-compat-check/blob/main/THIRD_PARTY_NOTICES.md)，均随 npm 包提供。
