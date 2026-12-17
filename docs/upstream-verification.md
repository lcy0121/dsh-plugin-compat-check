# 插件市场与安装入口核验

安装 **0.2.8** 请按 [README](../README.md#快速开始) 指定版本或使用本地安装包。宿主验收和发行回执见 [current-state.json](current-state.json)。

## 2026-12-17入口复查

- **dshmarket。** [GitHub 发行](https://github.com/dsh-market/dsh-market/releases/tag/v1.88.4)与 [npm](https://registry.npmjs.org/dshmarket/1.88.4) 均为 1.88.4。上游已修复 [Desktop 工作区安装](https://github.com/dsh-market/dsh-market/pull/1424)、[更新失败通知布局](https://github.com/dsh-market/dsh-market/pull/1427)和[中断修复保留 GitHub 来源](https://github.com/dsh-market/dsh-market/pull/1429)。[#928](https://github.com/dsh-market/dsh-market/issues/928) 和 [#1047](https://github.com/dsh-market/dsh-market/issues/1047) 已关闭，失败原因展示 [#984](https://github.com/dsh-market/dsh-market/issues/984) 仍开放。
- **待实测。** [新装路由](https://github.com/dsh-market/dsh-market/blob/5cdbf235bf577b349b51dc65f9cc50609c692b7e/src/routes.ts#L10310-L10322)在未指定版本且 latest 缺失或格式无效时仍按包名安装并记录警告。需在 Desktop 核对用户可见提示和实际版本，分别用 npm 与 GitHub 来源复验下述中断恢复流程，核对重启后来源、激活状态和恢复记录。12 月 14 日的八组路由结果仅覆盖 1.88.2。
- **1024 商店。** 本项目 [npm](https://registry.npmjs.org/dsh-plugin-compat-check/0.2.8) 已发布 0.2.8。[商店接口](https://deepseek1024.com/api/v2/plugins/lcy0121/dsh-plugin-compat-check/plugin) 仍只有 GitHub 子目录安装，验证为 `unknown/not_checked`，`checkedAt` 为空。[#22](https://github.com/imsai-sh/dsh-1024store/issues/22) 仍开放。待新增 npm 入口后核对安装版本、面板加载和报告。

## 2026-12-15入口复查

- **1024 商店。** [#22](https://github.com/imsai-sh/dsh-1024store/issues/22) 仍开放。[详情接口](https://deepseek1024.com/api/v2/plugins/lcy0121/dsh-plugin-compat-check/plugin) 只列出 GitHub 的 `plugin` 子目录，状态为 `unknown/not_checked`，`checkedAt` 为 `null`。[npm 元数据](https://registry.npmjs.org/dsh-plugin-compat-check/latest) 已声明 `repository.directory=plugin`。待商店列出 npm 包和版本后，需从该入口全新安装，核对实际版本及兼容性报告。
- **dshmarket 新装告警。** [#1047](https://github.com/dsh-market/dsh-market/issues/1047) 已关闭。[GitHub 最新发行](https://github.com/dsh-market/dsh-market/releases/tag/v1.88.2) 与 [npm](https://registry.npmjs.org/dshmarket/1.88.2) 均为 1.88.2，标签提交与 npm 的 `gitHead` 一致。未指定版本且两次查询均失败时，新装会记录警告，包管理器可能选中较旧版本。桌面端是否显示提示仍待实测。
- **中断恢复。** [#928 的关闭说明](https://github.com/dsh-market/dsh-market/issues/928#issuecomment-7134742928) 提到，1.66.47 开始在更新或卸载前记录操作，1.73.3 修正了仅凭文件存在就判定恢复成功的问题。维护者将失败原因展示转至仍开放的 [#984](https://github.com/dsh-market/dsh-market/issues/984)。仍需在 Desktop 模拟缺失 bundle 配置行，连续重启两次，核对服务激活状态及恢复记录，再手动移除并重装，确认请求完成且服务可用。

## 2026-12-14入口复查

核对 dshmarket 1.88.2 的 npm 原包 SHA-512 后，用独立配置、本地模拟 registry 和模拟包管理器测试原包 HTTP 路由。更新使用 CLI runner 模式。表中为两条路由传给包管理器的安装目标。

| npm 元数据查询 | [新装](https://github.com/dsh-market/dsh-market/blob/57aca961c8ace7115f7913b8ae0e7a3aadd66c9d/src/routes.ts#L10111-L10123) | [更新](https://github.com/dsh-market/dsh-market/blob/57aca961c8ace7115f7913b8ae0e7a3aadd66c9d/src/routes.ts#L7479-L7489) |
|---|---|---|
| 主查询成功 | `包名@2.0.0` | `包名@2.0.0` |
| 主查询失败，备用查询成功 | `包名@2.0.0` | `包名@2.0.0` |
| 两次都失败，指定 2.0.0 | `包名@2.0.0` | `包名@2.0.0` |
| 两次都失败，未指定版本 | 仅传包名，记录警告 | `包名@latest`，记录警告 |

最后一行只有[更新响应](https://github.com/dsh-market/dsh-market/blob/57aca961c8ace7115f7913b8ae0e7a3aadd66c9d/src/routes.ts#L8698)包含 `versionUnverified`。八组均返回 HTTP 200 且保留 `minimumReleaseAge`。模拟包管理器固定写入测试包 2.0.0，未验证实际 pnpm 选版或桌面界面。

## 历史行为验收

- **11 月 25 日。** [1.84.1 新装源码](https://github.com/dsh-market/dsh-market/blob/b8147f2fa67fa22085372458f66d09f16cc8ced1/src/routes.ts#L9392-L9400) 尚无双查询失败的专门警告，[更新已有警告](https://github.com/dsh-market/dsh-market/blob/b8147f2fa67fa22085372458f66d09f16cc8ced1/src/routes.ts#L6922-L6934)。
- **11 月 15 日和 20 日。** [1.73.19](https://github.com/lcy0121/dsh-plugin-compat-check/blob/61e9e71b3c5f0aab8a5dbaf3310e1ee67749aa5e/docs/upstream-verification.md) 和 [1.73.25](https://github.com/lcy0121/dsh-plugin-compat-check/blob/66419340127687a3494f4040f5705afd26f0edb2/docs/upstream-verification.md#2026-11-20复查) 各测六组恢复函数和八组 HTTP 路由。五次触发最多重装三次。后者已保留管理器错误码，仍省略错误正文，达到重试上限后会提示前往设置。同期确认 [awesome #717](https://github.com/0xsline/awesome-deepseek-harness/pull/717) 已合并。
- **11 月 6 日。** [DSH Desktop 0.2.2-rc.1 实测](https://github.com/lcy0121/dsh-plugin-compat-check/blob/cdbed0ee32196a1189b852c2d7b59c867d3ab243/docs/upstream-verification.md) 使用独立配置和模拟 registry。缺失 bundle 配置行后，两次重启均未恢复服务，恢复记录中 `attempts` 依次为 1、2。手动移除已写盘并清空记录，HTTP 请求在 45 秒观测期内未返回，未继续重装。
