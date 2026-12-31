# dsh-plugin-compat-check

설치된 DSH 플러그인에서 문제가 될 수 있는 호출을 찾습니다. 현재 버전 **0.2.11**은 DSH 0.4.0-rc.2의 정적 검사와 업그레이드 사전 검사를 지원합니다.

[简体中文](README.md) | [English](README.en.md) | **한국어** | [Star ⭐](https://github.com/lcy0121/dsh-plugin-compat-check)

## 빠른 시작

1. 데스크톱 앱을 한 번 열고 완전히 종료한 뒤 내장 `dsh`를 사용하세요. npm으로 DSH를 설치했다면 `pnpm --version`을 확인하고 `desktop`을 `web`으로 바꾸세요.

   ```sh
   npm view dsh-plugin-compat-check@0.2.11 version &&
   dsh plugin --profile desktop add dsh-plugin-compat-check@0.2.11
   ```

2. 앱을 다시 열거나 `dsh web`을 실행하세요. DSH 0.3.0-rc.2–rc.5 및 0.4.0-rc.1–rc.2의 사이드바에서 **플러그인(Plugins) → 호환성(Compatibility)** 메뉴를 여세요. 이전 버전은 왼쪽 아래 더 보기(⋯) 또는 프로필 사진에서 **설정 → 내장 플러그인 → 호환성**으로 이동하세요.
3. 상단에 전체 수와 비호환, 부분 사용 가능, 알 수 없음, 사용 가능 항목 수가 표시됩니다. 플러그인을 펼쳐 소스 위치, 근거와 검사 한계를 확인하세요.

## 설치와 사용

전체 tgz를 [직접 빌드](plugin/README.md#从源码构建安装)하거나 검증하세요. 파일이 있는 디렉터리에서 실제 사용할 프로필에 설치하세요.

```sh
dsh plugin --profile desktop add "file:$PWD/dsh-plugin-compat-check-0.2.11.tgz"
```

npm 패키지는 패널, `compat_check`, skill을 제공합니다. 상세 화면과 배지는 패키지가 확인될 때만 판정을 표시합니다. CLI, 설치·일괄 검사, 작성자 CI와 기능 상태 검사는 저장소에서만 실행합니다.

패널은 호스트 언어(중국어·영어·한국어)를 따르며 그 외에는 영어로 표시합니다. 설정은 로컬에 저장되고 전환 시 필터·초안·근거가 유지됩니다.

| 화면 | 사용법 |
|---|---|
| 검사 결과 | 버전, 카탈로그, 캐시 시각을 확인하고 결과를 필터링합니다. 공유 전 보고서와 검사 한계를 확인하세요. |
| 의존 관계와 잠재적 영향 | 서비스, 제공자 후보와 경로를 봅니다. 선언과 로더 상태만으로 장애 전파를 확정할 수 없습니다. |
| 발견 사항의 수동 검토 | 편집기에서 상태와 근거를 저장하고 원래 위치로 돌아갑니다. |
| 업그레이드 전 호환성 사전 검사(정적) | DSH 설치나 업그레이드 없이 정확한 버전으로 비교합니다. |
| 기록 / 기능 검증 | 기록에서 보관함 관리 및 스냅샷 비교, 기능 검증에서 상태 검사 또는 업무 검증 JSON 오프라인 가져오기 |
| 페이지 하단 | 버전, 샘플링과 출처를 확인합니다. |

화면을 전환해도 필터와 스크롤 위치가 유지됩니다. ‘원인 및 권장 조치 보기’는 필터를 초기화하고 첫 대상 플러그인으로 이동합니다. 상세 목록은 페이지당 50개이며 넓은 표는 가로로 스크롤합니다. 필터와 관계없이 전체를 내보냅니다.

**문제 해결** · 기본 `chat` 프리셋에서 `compat_check`가 숨겨질 수 있습니다. `UNKNOWN_TOOL`이 표시되면 새 `standard` 세션에서 다시 시도하세요. 401이면 다시 로그인하세요. 403이면 로컬 DSH 출처와 owner 권한을, 503이면 인증 서비스를 확인하세요. 로그인 링크와 쿠키는 공유하지 마세요.

### 수동 검토와 이력

검토는 판정과 기준선을 바꾸지 않습니다. 소스·대상·근거 변경 시 다시 검토하세요. 새로고침 전 초안을 저장하고 보관 전 백업하세요. 저장한 스냅샷 두 개를 비교할 수 있습니다. [저장 한도와 식별 기준](docs/guide.md#人工处置归档与本地历史报告)

## 지원 범위

API 카탈로그 인증은 **0.2.0-rc.2, 0.2.1-rc.2, 0.2.1-rc.3, 0.2.1-rc.5, 0.2.2-rc.1, 0.2.2-rc.2, 0.2.2-rc.3, 0.2.2-rc.5, 0.3.0-rc.2, 0.3.0-rc.3, 0.3.0-rc.4, 0.3.0-rc.5, 0.4.0-rc.1, 0.4.0-rc.2** 버전에만 적용됩니다.

플러그인은 Node `^22.19.0 || >=24`, DSH `>=0.2.0-rc.2`가 필요합니다. DSH 0.3.0-rc.3–rc.5 및 0.4.0-rc.1–rc.2에는 Node `^24.22.3 || >=26.13.1`이 필요합니다. 미등록 버전은 일반 검사에 참고 카탈로그를 사용하며 사전 검사는 지원하지 않습니다.

DSH 0.4.0-rc.2의 API 시그니처는 rc.1과 같지만 새 텍스트 파일의 권한과 대화 분기 조건이 달라졌습니다. 2 MiB 초과 소스는 건너뛰고 경로, 바이트 수와 상한을 표시합니다. 부분 보고서는 캐시할 수 있으며 마지막 전체 검사 기준선은 유지됩니다.

선언 통과, 활성화, 충돌 미발견이 정상 동작을 보장하지는 않습니다. Windows는 별도 검증이 필요합니다. [검증 및 배포 기록](docs/current-state.json) · [상위 프로젝트 확인](docs/upstream-verification.md)

**화면 예시** · 0.2.8 한국어 패널과 중국어로 설정한 DSH 0.3.0-rc.2 호스트. 2026-12-14, macOS Desktop 내장 런타임, 격리된 테스트 데이터.

![호환성 검사 결과와 분석 한계](plugin/assets/compat-overview-ko-0.2.8.png)

중국어 화면 · [수동 검토](plugin/assets/compat-review-0.2.8.png) · [업그레이드 사전 검사](plugin/assets/compat-upgrade-0.2.8.png) · [이력](plugin/assets/compat-history-0.2.8.png)

## 저장소 CLI

0.2.11 소스 루트에서 실제 프로필 경로와 호스트 버전으로 실행하세요.

```sh
npm ci --ignore-scripts
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.2 --no-baseline
```

| 옵션 | 용도 |
|---|---|
| `--nm <dir>` | 프로필 또는 node_modules 디렉터리(필수) |
| `--dsh-version <v>` / `--upgrade-to <v>` | 검사 버전, 사전 검사에서는 현재 버전과 대상 버전 |
| `--probe <json>` / `--probe-boot` | 관측 기록 읽기 또는 임시 호스트 시작 |
| `--json` / `--quiet` | 전체 JSON 또는 한 줄 요약 |
| `--no-baseline` / `--dry-run` | 기준선 접근 생략 또는 저장 없이 비교 |
| `--baseline-file <path>` | 기준선 파일 경로 지정 |
| `--issue-report` | 기준선에 접근하지 않고 Markdown 진단 보고서 생성 |
| `--rules <json>` / `--catalog <json>` | 규칙 또는 참고 카탈로그 지정 |
| `--help` / `--version` | 도움말 또는 도구 버전 |

정적 검사는 오프라인에서 플러그인 실행 없이 진행합니다. 전체 검사 후 기준선을 갱신하되 손상된 원본은 보존합니다. `--probe-boot`, 설치 검사와 기능 상태 검사 `--run`은 플러그인을 실행하므로 승인이 필요합니다. 별도 프로필은 OS 격리를 제공하지 않습니다.

## 업그레이드 사전 검사와 종료 코드

`compat_check({"upgradeTo":"0.4.0-rc.2"})`는 현재 호스트와 비교해 `upgradePreview`를 반환합니다. CLI에서는 양방향으로 비교할 수 있습니다.

```sh
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.1 --upgrade-to 0.4.0-rc.2 --json
node bin/compat-check.mjs --nm ~/.dsh/profiles/desktop --dsh-version 0.4.0-rc.2 --upgrade-to 0.4.0-rc.1 --json
```

위 열세 버전 중 두 버전으로 같은 파일을 비교합니다. 프로브, 예외, 일반 기준선 없이 새로 생기거나 악화된 위험만 집계합니다. 코드 0에도 기존 위험은 남을 수 있습니다.

| 코드 | 일반 검사 | 업그레이드 사전 검사 |
|---|---|---|
| 0 | 충돌 미발견 | 새로 생기거나 악화된 위험 없음 |
| 1 | 부분 사용 가능 또는 알 수 없음 | 비치명적 위험만 있음 |
| 2 | 비호환 | 치명적 위험 포함 |
| 3 | 도구 또는 입력 오류 | 미등록 버전 또는 사전 검사 실패 |

[가이드](docs/guide.md) · [작성자 CI](docs/author-ci.md) · [규칙](rules/README.md) · [Skill](skill/README.md) · [유지보수](docs/maintaining.md) · [개발 계획](docs/Plan.md)

## License

[MIT](LICENSE) · [제3자 의존성과 라이선스](THIRD_PARTY_NOTICES.md).
