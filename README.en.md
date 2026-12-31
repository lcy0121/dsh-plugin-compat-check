# dsh-plugin-compat-check

Find calls in installed DSH plugins that may break. Version **0.2.11** supports static checks and upgrade previews for DSH 0.4.0-rc.2.

[简体中文](README.md) | **English** | [한국어](README.ko.md) | [Star ⭐](https://github.com/lcy0121/dsh-plugin-compat-check)

## Quick start

1. Open Desktop once, quit it completely and use its bundled `dsh`. For DSH installed via npm, check `pnpm --version` and replace `desktop` with `web`.

   ```sh
   npm view dsh-plugin-compat-check@0.2.11 version &&
   dsh plugin --profile desktop add dsh-plugin-compat-check@0.2.11
   ```

2. Reopen Desktop or run `dsh web`. In DSH 0.3.0-rc.2–rc.5 and 0.4.0-rc.1–rc.2, select **Plugins → Compatibility** in the sidebar. On older hosts, open More (⋯) or your avatar at the bottom left, then **Settings → Built-in plugins → Compatibility**.
3. Review the total and counts for Incompatible, Partially available, Unknown and Available. Expand a plugin for source locations, evidence and coverage limits.

## Install and use

[Build](plugin/README.md#从源码构建安装) or verify the complete tgz. From its directory, install into the profile you use.

```sh
dsh plugin --profile desktop add "file:$PWD/dsh-plugin-compat-check-0.2.11.tgz"
```

The npm package includes the panel, `compat_check` and a skill. Details and badges show verdicts only for identified packages. The CLI, install checks, batch scans, author CI and health runner are repository-only.

The panel follows DSH’s language (Chinese, English or Korean) with English fallback. Changing language preserves filters, drafts and evidence. Preferences stay local.

| Panel | What to do |
|---|---|
| Results | Check version, catalogue and cache time. Filter findings. Preview reports before sharing, including coverage limits. |
| Dependencies and potential impact | Inspect services, candidate providers and paths. These show potential impact only. |
| Manual review of findings | Save status and evidence, then return to the finding. |
| Pre-upgrade compatibility check (static) | Enter an exact version without installing or upgrading DSH. |
| History / Verification | Manage archives and compare snapshots in History. Import health or business verification JSON offline in Verification. |
| Footer | Inspect versions, sampling and sources. |

Switching views preserves filters and reading position. “View causes and suggestions” clears filters and jumps to the first affected plugin. Details show 50 items per page. Wide tables scroll horizontally. Exports include all results.

**Troubleshooting** · The built-in `chat` preset can hide `compat_check`. For `UNKNOWN_TOOL`, retry in a new `standard` session. For 401, sign in again. For 403, check the local DSH origin and owner role. For 503, check host authentication. Keep login links and cookies private.

### Manual review and history

Reviews leave verdicts and baselines intact. Recheck after source, target or evidence changes. Save drafts before reloading. Back up before archiving. Select two saved snapshots to compare them. See [storage and identity rules](docs/guide.md#人工处置归档与本地历史报告).

## Compatibility

The API catalogues are certified for **0.2.0-rc.2, 0.2.1-rc.2, 0.2.1-rc.3, 0.2.1-rc.5, 0.2.2-rc.1, 0.2.2-rc.2, 0.2.2-rc.3, 0.2.2-rc.5, 0.3.0-rc.2, 0.3.0-rc.3, 0.3.0-rc.4, 0.3.0-rc.5, 0.4.0-rc.1 and 0.4.0-rc.2** only.

The plugin requires Node `^22.19.0 || >=24` and DSH `>=0.2.0-rc.2`. DSH 0.3.0-rc.3–rc.5 and 0.4.0-rc.1–rc.2 require Node `^24.22.3 || >=26.13.1`. Unlisted versions use a reference catalogue for ordinary checks and cannot be previewed.

DSH 0.4.0-rc.2 keeps the rc.1 API signatures but changes permissions for new text files and when a turn can be forked. The panel skips source files over 2 MiB, listing paths, sizes and limits. Cached partial reports preserve the last complete baseline.

Valid declarations, activation and clean scans cannot guarantee functionality. Test Windows separately. See [verification and release records](docs/current-state.json) and [upstream checks](docs/upstream-verification.md).

**Screenshot** · English panel in 0.2.8 on a Chinese-language DSH 0.3.0-rc.2 host. Isolated test data, macOS Desktop bundled runtime, 2026-12-14.

![Compatibility results and coverage limits](plugin/assets/compat-overview-en-0.2.8.png)

More panels in Chinese · [Manual review](plugin/assets/compat-review-0.2.8.png) · [Upgrade preview](plugin/assets/compat-upgrade-0.2.8.png) · [History](plugin/assets/compat-history-0.2.8.png)

## Repository CLI

Run from the 0.2.11 source root. Substitute your actual profile path and host version.

```sh
npm ci --ignore-scripts
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.2 --no-baseline
```

| Option | Purpose |
|---|---|
| `--nm <dir>` | Required profile or node_modules directory |
| `--dsh-version <v>` / `--upgrade-to <v>` | Version to check, or current and target for previews |
| `--probe <json>` / `--probe-boot` | Read observations or launch a temporary host |
| `--json` / `--quiet` | Full JSON or one-line summary |
| `--no-baseline` / `--dry-run` | Skip baseline access or compare without writing |
| `--baseline-file <path>` | Custom baseline path |
| `--issue-report` | Markdown diagnostic report without baseline access |
| `--rules <json>` / `--catalog <json>` | Override rules or the reference catalogue |
| `--help` / `--version` | Help or tool version |

Static checks run offline without executing plugins. Complete scans update the baseline by default, preserving corrupt originals. `--probe-boot`, install checks and health `--run` execute plugins and require consent. A separate profile provides no OS sandbox.

## Upgrade preview and exit codes

Call `compat_check({"upgradeTo":"0.4.0-rc.2"})` to compare the current host with your target. See `upgradePreview` for results. The CLI supports either direction.

```sh
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.1 --upgrade-to 0.4.0-rc.2 --json
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.2 --upgrade-to 0.4.0-rc.1 --json
```

Preview compares the same files under any two listed versions without probes, exemptions or baselines. Only new or worsened risks count. Code 0 may include existing risks.

| Code | Ordinary check | Upgrade preview |
|---|---|---|
| 0 | No conflict found | No new or worsened risks |
| 1 | Partially available or unknown | Nonfatal risks only |
| 2 | Incompatible | Includes fatal risks |
| 3 | Tool or input error | Unregistered version or failed preview |

[Guide](docs/guide.md) · [Author CI](docs/author-ci.md) · [Rules](rules/README.md) · [Skill](skill/README.md) · [Maintenance](docs/maintaining.md) · [Plan](docs/Plan.md)

## License

[MIT](LICENSE) · [Third-party dependencies and licenses](THIRD_PARTY_NOTICES.md).
