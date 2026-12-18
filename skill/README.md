# Skill 注册与维护

本分支的 **0.2.9** 随插件提供当前检查、升级预检和报告解读。用法见 [SKILL.md](SKILL.md)，支持范围见[验收记录](../docs/current-state.json)。

DSH 不会自动发现包内文件。插件在作用域内通过 `skills.registerProvider` 注册 list/get。provider 与 skill 同名 `dsh-plugin-compat-check`，来源为 bundled，优先级 600。

只编辑本目录的 SKILL.md。文件头使用单行 name 和 description，name 用小写连字符形式。宿主去掉文件头并 trim 后正文为 **6076 字符**（JavaScript UTF-16）。提交前同步随包副本并验证注册、安装和打包。

```sh
node plugin/scripts/stage-skill.mjs
node --test test/skill.test.mjs test/docs.test.mjs
```

独立安装用 `./dsh-plugin-compat-check.sh --install-skill`，写入 `${DSH_AGENTS_HOME:-$HOME/.agents}/skills/dsh-plugin-compat-check/SKILL.md`。覆盖不同内容须加 `--force`。独立安装只复制说明，CLI 仍需仓库和根依赖。
