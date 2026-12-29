# 插件市场与安装入口核验

**0.2.10** 安装见[快速开始](../README.md#快速开始)。以下按核验日期记录各入口状态。宿主验收和发行回执见 [current-state.json](current-state.json)。

## 2026-12-25入口复查

- **dshmarket。** [GitHub 发行](https://github.com/dsh-market/dsh-market/releases/tag/v1.88.11)和 [npm](https://registry.npmjs.org/dshmarket/1.88.11) 均为 1.88.11。核对 npm 原包 SHA-512 后，按下表复测新装与更新共八组 HTTP 路由，结果与 1.88.2 一致。两次查询失败且未指定版本时，[新装](https://unpkg.com/dshmarket@1.88.11/lib/routes.js)仅记录警告，更新响应另含 `versionUnverified`。
- **中断恢复。** [原包恢复函数](https://unpkg.com/dshmarket@1.88.11/lib/pending-updates.js)六组检查通过。缺失 bundle 配置行且管理器失败时保留记录，报告含错误码，省略错误正文。另测 npm 精确版本和 GitHub 子目录两种来源，移除依赖声明后分别从磁盘读取记录两次，重试目标均保留原来源，`attempts` 依次为 1、2。以上使用模拟管理器。[#984](https://github.com/dsh-market/dsh-market/issues/984) 仍开放，聚焦 pnpm 存储路径冲突后的重试。
- **Desktop Host 实测。** macOS 上用解包的 DSH 0.3.0-rc.5、内置 pnpm、PluginManager 和 dshmarket 1.88.11，在隔离配置和模拟 registry 中安装合成插件。两次版本查询失败后，新装日志有警告，HTTP 200 响应未标记版本未核验，实际安装并激活 2.0.0。未验证桌面窗口是否显示告警。
- **两种来源均未自动恢复。** 分别为 npm 和 GitHub 子目录来源构造缺失 bundle 配置行的中断记录。每组连续两次启动 Host，来源保留，重试次数从 1 增至 2，服务始终未激活。GitHub 组配置了本地镜像，移除旧包时即失败，未进入下载阶段。npm 组手动移除返回 HTTP 500（非活动上下文无法获取 loader），但依赖、文件和待恢复记录已清除。重装返回 HTTP 200，恢复一条 bundle 配置且服务重新激活。不能仅凭返回码判断最终状态。
- **1024 商店。** [npm](https://registry.npmjs.org/dsh-plugin-compat-check/0.2.8) 已发布 0.2.8。[商店接口](https://deepseek1024.com/api/v2/plugins/lcy0121/dsh-plugin-compat-check/plugin) 仍只有 GitHub 子目录安装，验证为 `unknown/not_checked`，`checkedAt` 为空。[#22](https://github.com/imsai-sh/dsh-1024store/issues/22) 仍开放。待新增 npm 入口后核对安装版本、面板加载和报告。

## 2026-12-17入口复查

1.88.4 已修复 [Desktop 工作区安装](https://github.com/dsh-market/dsh-market/pull/1424)、[更新失败通知布局](https://github.com/dsh-market/dsh-market/pull/1427)和[中断修复保留 GitHub 来源](https://github.com/dsh-market/dsh-market/pull/1429)。

## 2026-12-15入口复查

[#1047](https://github.com/dsh-market/dsh-market/issues/1047) 已关闭。[#928 的关闭说明](https://github.com/dsh-market/dsh-market/issues/928#issuecomment-7134742928) 提到，1.66.47 开始在更新或卸载前记录操作，1.73.3 修正了仅凭文件存在就判定恢复成功的问题。1024 仅列 GitHub，尽管 [npm 元数据](https://registry.npmjs.org/dsh-plugin-compat-check/latest) 已声明 `repository.directory=plugin`。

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
