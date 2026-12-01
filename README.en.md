# dsh-plugin-compat-check

Checks **installed DSH plugins** against a target version, with source locations, evidence and coverage limits. Declaration acceptance, activation or no findings does not prove business functionality. [Star ⭐](https://github.com/lcy0121/dsh-plugin-compat-check)

[简体中文](README.md) | **English** | [한국어](README.ko.md)

## Quick start

1. Run this command in a terminal. Replace `desktop` with your DSH profile name if you use a different one.

   ```sh
   dsh plugin --profile desktop add dsh-plugin-compat-check@0.2.7
   ```

2. In the DSH window for that profile, open the bottom-left More (⋯) or avatar menu and select **Settings → Built-in plugins → Compatibility**.
3. At the top of the page, you’ll see the number of installed plugins and the counts for Incompatible, Partially available, Unknown, and Available. Expand a plugin to see the evidence for its verdict.

## Versions and entry points

The current version is **0.2.7**. When a source file exceeds 2 MiB, the compatibility page skips that file and checks the rest. Expand the plugin’s coverage limits for the path, size in bytes and limit. Partial reports can be cached. The baseline retains the last complete result.

Certified exact catalogues remain **0.2.0-rc.2, 0.2.1-rc.2, 0.2.1-rc.3, 0.2.1-rc.5, 0.2.2-rc.1, 0.2.2-rc.2, 0.2.2-rc.3 and 0.2.2-rc.5**. Node `^22.19.0 || >=24`; declared host minimum `>=0.2.0-rc.2` does not certify future hosts.

The npm plugin provides the page, details/badges, `compat_check` and skill. The CLI, install checks, batches, author CI and health runner ship in the repository. The npm package has no CLI bin. See [acceptance and release receipts](docs/current-state.json) and the dated [upstream checks](docs/upstream-verification.md).

## Install and use

To install from a local archive, verify its digest before running this command.

```sh
dsh plugin --profile <profile> add file:/absolute/path/dsh-plugin-compat-check-0.2.7.tgz
```

For the npm install command and the path to the panel, see [Quick start](#quick-start). Agents can also call `compat_check`. To install from source, [build the complete tgz](plugin/README.md#从源码构建安装).

### Using each panel

The panel follows the host language and supports Chinese, English and Korean, with English as fallback. Switching keeps filters, drafts and original evidence. Preferences stay local.

| Panel | Actions |
|---|---|
| Main results | Verify target, time/cache and catalogue; recheck, search/filter and expand findings. Preview diagnostic reports before copying; retain coverage and uncertified-target warnings. |
| Dependencies and potential impact | Expand dependencies, candidate providers and paths; declarations/loader states do not prove availability or failure propagation. |
| Manual review | Navigate from a finding, record status/evidence and explicitly save; return to the corresponding finding. |
| Static upgrade preview | Enter an exact target version; does not install or upgrade DSH. |
| Advanced tools | Load review archives, save/compare snapshots or import health JSON on demand; no automatic execution, collection or upload. |
| Footer information | Inspect tool version, sampling and target provenance. |

Auxiliary content starts collapsed. Results/dependencies/findings/upgrade details show 50 items per page; wide tables scroll in narrow containers. Filters/pages never trim full exports. Details/badges show one plugin. On 401, reopen the host login entry; never share login URLs/cookies.

### Manual review and history

Save a review status and note. Revisit it when the source, target or evidence changes. Save or copy drafts before reloading. Reviews preserve findings and baselines.

Back up before archiving. Save snapshots explicitly and select two to compare. See the [guide](docs/guide.md#人工处置归档与本地历史报告) for capacity and identity rules.

## Screenshots

0.2.7 on DSH 0.2.2-rc.5. The English panel shows synthetic data from Linux CI on 2026-11-23.

![Compatibility results and coverage limits](plugin/assets/compat-overview-en-0.2.7.png)

## Repository CLI

```sh
git clone --branch main https://github.com/lcy0121/dsh-plugin-compat-check.git
cd dsh-plugin-compat-check
npm ci --ignore-scripts
node bin/compat-check.mjs --nm ~/.dsh/profiles/<profile> --no-baseline
```

| Option | Purpose |
|---|---|
| `--nm <dir>` | Profile or node_modules; required |
| `--dsh-version <v>` | Target DSH; current version in preview mode |
| `--probe <json>` / `--probe-boot` | Read observations / explicitly launch a temporary host |
| `--json` / `--quiet` | Full JSON / summary |
| `--no-baseline` / `--dry-run` | No baseline reads/writes / compare without writing |
| `--baseline-file <path>` | Custom baseline path |
| `--issue-report` | Markdown for preview and manual sharing |
| `--rules <json>` / `--catalog <json>` | Override rules / reference catalogue |
| `--help` / `--version` | Full help / tool version |

Ordinary static checks do not execute targets or use the network, but write their own baseline by default. Incomplete scans do not advance it; invalid originals remain intact. Probe-boot, install checks and health run execute targets and require authorization. Private profiles are not OS sandboxes.

## Upgrade preview and verification

Call `compat_check({"upgradeTo":"0.2.2-rc.5"})`; the current version comes from the host and results use `upgradePreview`. CLI requires both exact versions:

```sh
node bin/compat-check.mjs --nm <profile> --dsh-version 0.2.2-rc.3 --upgrade-to 0.2.2-rc.5 --json
```

Compare any pair of the eight registered versions; unknown versions exit 3. Preview statically compares the same private bytes without probes, exemptions or ordinary baselines. Preview codes 0/1/2 mean no/nonfatal/fatal new or worsened risks; 3 means unable to preview. Zero may retain old risks. Ordinary codes are **0 no conflict found, 1 partially usable or unknown, 2 incompatible, 3 tool/input error**.

Windows and general business functionality require separate acceptance. See [Plan](docs/Plan.md), [guide](docs/guide.md), [maintenance](docs/maintaining.md), [author CI](docs/author-ci.md), [rules](rules/README.md) and [skill](skill/README.md).

## License

[MIT](LICENSE) · [Third-party dependencies and licenses](THIRD_PARTY_NOTICES.md).
