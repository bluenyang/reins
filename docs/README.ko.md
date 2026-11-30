# reins

[![English](https://img.shields.io/badge/English-README-blue)](../README.md)
[![npm](https://img.shields.io/npm/v/@bluenyang/reins?label=npm)](https://www.npmjs.com/package/@bluenyang/reins)
[![license](https://img.shields.io/npm/l/@bluenyang/reins)](../LICENSE)
<br>
[![Node](https://img.shields.io/badge/Node-%E2%89%A522-339933?logo=nodedotjs&logoColor=white)](../package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)](../cli/tsconfig.json)
[![pnpm](https://img.shields.io/badge/pnpm-workspace-F69220?logo=pnpm&logoColor=white)](../package.json)
<br>
[![AGENTS.md](https://img.shields.io/badge/AGENTS.md-supported-555)](https://agents.md)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-SKILL.md-555)](https://agentskills.io)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-supported-D97757?logo=claude&logoColor=white)](https://code.claude.com)
[![Codex](https://img.shields.io/badge/Codex-supported-412991?logo=openai&logoColor=white)](https://developers.openai.com/codex)
[![Antigravity](https://img.shields.io/badge/Antigravity%20(agy)-supported-4285F4?logo=google&logoColor=white)](https://antigravity.google)
[![Cursor](https://img.shields.io/badge/Cursor%20Agent-supported-000000?logo=cursor&logoColor=white)](https://cursor.com)

**AI를 활용하는 프로젝트의 세팅을 일관되게 유지하고, 반복은 에이전트가, 최종 결정은 사람이 하도록 합니다.**

reins는 저장소의 에이전트 하네스를 관리합니다. 코딩 에이전트가 그 저장소에서 일하는 방식을 정하는 파일(`AGENTS.md`, 스킬, 역할, 모델 할당)을 설치·이전·갱신·설정하는 것이 전부입니다. reins가 설치한 것은 프로젝트가 일하는 동안 reins를 실행하지 않습니다. 검사는 프로젝트의 훅 도구가 프로젝트의 명령으로 돌리고, plan 확인과 머지와 배포는 사람이 합니다.

## 왜 만들었나

reins는 루프 엔지니어링에서 시작했습니다. 단계마다 명령이 있었고, 사람이 루프를 지켜보다가 다음 단계를 불러야 했습니다. 같은 하네스를 프로젝트마다 손으로 복사하다 보니 사본끼리 갈라졌고, 새 프로젝트에 하네스를 깔 때마다 같은 장문 프롬프트를 다시 써야 했습니다. reins는 이 일을 하네스를 설치하고 옮기고 갱신하는 도구로 바꿉니다.

0.3까지 reins는 단계마다 에이전트를 통제하고 억제하려 했습니다. 처음에는 검증기로, 그다음에는 필수 감사로 했습니다. 그러다 한 프로젝트에서는 리뷰 루프가 여섯 시간 넘게 멈추지 않았고, 불필요한 리뷰와 감사 때문에 모델의 행동도 위축됐습니다. 진행해도 되는 자리에서도 단계마다 허락을 구했고, 감사를 맞추려고 끝난 작업을 다시 고쳐 썼습니다. 0.4는 반대로 갑니다. 강한 모델에게는 제약 대신 맥락을 주고, 중요한 결정은 사람이 쥐고, 작은 오픈 모델은 필요하면 전체 하네스를 고를 수 있게 합니다.

각 결정에 어떻게 이르렀는지는 [docs/conversation/](conversation/README.md)에 있습니다.

## 상태

**0.3.4가 최신 릴리스입니다.** 0.4는 `master`에 있고 아직 배포 전이며, 이 문서는 0.4를 설명합니다. 버전마다 바뀐 것은 [CHANGELOG.md](../CHANGELOG.md)에, 다음 계획은 [로드맵](ROADMAP.ko.md)에 있습니다.

```sh
npx @bluenyang/reins install
```

## 동작 방식

- **기본은 단일 에이전트입니다.** 에이전트 하나(PM)가 일을 합니다. 조사, 리뷰, 감사처럼 읽기 위주의 일이나 서로 독립된 기능을 나란히 만들 때는 같은 모델의 서브에이전트를 쓸 수 있습니다. 멀티는 역할군(PM, PL, Planner, Implementer, Executor, Advisor, Auditor)에 모델을 할당해 켜고, 모델이 없는 군의 일은 PM이 합니다. 근거는 Anthropic의 [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)(2026-10-22)입니다.
- **흐름이 아니라 스킬입니다.** 모델이 `.agents/skills/`의 스킬을 설명을 보고 고릅니다. 순서를 강제하지 않고, 작은 수정은 빠른 길로 갑니다(spec과 plan 없이 첫 리뷰만). `AGENTS.md`에는 코드로 알 수 없는 것만 둡니다. 위임 표, 사람이 하는 일, 배치, 그리고 프로젝트 자신의 절입니다.
- **사람은 다섯 곳에서 나섭니다.** 요구를 말하고, plan을 확인하고, 완료 보고를 확인하고, 머지하고, 배포합니다(rc 포함). 그 사이에서 에이전트는 묻지 않고 진행합니다. Claude Code에서는 머지, 패키지 배포, 릴리스, 기본 브랜치나 태그로의 push가 `.claude/settings.json`에서 막혀 있어(강제가 아니라 실수를 막는 장치), 에이전트는 작업 브랜치를 push하고 PR을 여는 데까지 갑니다.
- **리뷰는 멈출 때를 압니다.** 첫 리뷰는 반드시 받고, 정확성만 봅니다. 머지를 막는 것은 Important뿐이고, 고친 것을 증명할 수 있으면(테스트 통과, 오류가 사라짐) 다시 리뷰하지 않습니다.
- **gate는 area로 나눕니다.** `gates.yaml`이 area와 경로를 잇고, 훅은 바뀐 파일이 닿은 area의 gate만 돌립니다. area가 없는 gate는 늘 돌고, `gates.yaml` 자체가 바뀌면 모든 gate가 돕니다. 전체 검사는 CI가 합니다.
- **감사는 선택입니다.** 사람이 시작할 때만 돌고, 위험만 봅니다. 비밀, 레드라인, 되돌릴 수 없는 변경, 근거 없는 검사입니다.
- **판이 둘입니다.** `light`(기본)는 스킬 본문만 두고, `full`은 단계별 참고 문서와 역할 파일, `rs-*` 에이전트를 더합니다. 작은 모델을 쓸 때를 위한 판입니다.
- **파일마다 수명이 있습니다.** 파일마다 주인과 지우는 때가 정해져 있습니다.

설계는 [design.ko.md](design.ko.md)에 있습니다.

## 작업 하나의 처음부터 끝까지

1. **아이디어.** 하고 싶은 것을 말합니다. 에이전트(`intent` 스킬)는 관련 정보를 찾아보고, 왜, 무엇을, 어떻게 바꾸고 싶은지 묻고, 더 나은 길이 보이면 그렇게 말하고, 정리한 것을 `.loctx/intent/`에 남깁니다. 정리된 항목은 `docs/ROADMAP.md`에 올라갑니다.
2. **spec.** 무언가를 만들고 싶다고 하면 `spec`이 intent를 묶어 요구와 기초 설계를 `.agents/spec/<NNN>_<slug>/spec.md`에 쓰고, 설계의 방향을 묻습니다.
3. **plan — 사람이 확인합니다.** `plan`이 plan을 하나 이상 씁니다. 바꿀 파일, 순서, 위험과 위협, 검증 방법, 사람이 볼 점이 들어갑니다. 확인하기 전에는 아무것도 만들지 않습니다.
4. **구현.** `implement`는 사람이 말한 방식(직접, 서브에이전트, 다른 벤더의 모델, 병렬)으로 plan을 따릅니다. plan이 틀린 것으로 드러나면 방향을 바꾸고 알립니다.
5. **PR과 첫 리뷰.** 에이전트가 작업 브랜치를 push하고, 완료 보고(바뀐 것, 구조, plan과 달라진 점, 로그 경로가 붙은 검증)를 담아 PR을 열고, 리뷰를 한 번 받습니다.
6. **머지와 배포는 사람이 합니다.** 머지와 모든 배포(rc 포함)는 사람의 몫입니다.

결함 수정이나 한 area 안에서 끝나는 작은 변경은 2와 3을 건너뜁니다. 에이전트가 고치고 첫 리뷰를 받은 뒤 보고에 "빠른 길"이라고 적습니다.

## 스킬 쓰기

설치한 뒤에는 평소처럼 에이전트와 이야기하면 됩니다. 말이 스킬의 설명과 맞으면 에이전트가 그 스킬을 고릅니다. 직접 부를 수도 있습니다. 예를 들어 Claude Code에서는 `/intent`입니다.

Claude Code, Codex, Antigravity(`agy`), Cursor Agent는 모두 `AGENTS.md`와 `.agents/skills/`의 스킬을 읽습니다(2026-11-30에 도구마다 확인). 그래서 어느 것이든 메인 에이전트가 될 수 있고, 위임 표의 실행 줄로 역할을 맡길 수도 있습니다. Claude Code에는 `rs-*` 서브에이전트와 `.claude/settings.json`의 deny 규칙이 더해집니다. 다른 도구에서는 머지와 배포를 `AGENTS.md`와 스킬의 글로만 막습니다.

| 이렇게 말하면 | 스킬 | 나오는 것 |
|---|---|---|
| "X를 하고 싶어, 왜냐하면 …", "…하면 어떨까" | `intent` | 질문, 조사, `.loctx/intent/`의 메모 |
| "X를 만들자" | `spec` | 요구와 기초 설계가 담긴 `spec.md`, 그리고 질문 |
| "시작할 준비 됐어", "계획 세워 줘" | `plan` | 확인받을 `plan.md` |
| "진행", "구현해 줘" | `implement` | 커밋, PR, 완료 보고 |
| "리뷰해 줘"(push할 때마다도) | `review` | 리뷰 한 번, 고친 것을 증명할 수 없을 때만 재리뷰 |
| "검사가 느려", "검사를 더하자" | `gates` | `gates.yaml` 제안 — 빼는 것부터 |
| "릴리스 노트 써 줘", Claude Code의 `/release`(`audit`, `retro`도 같음) | `release`, `audit`, `retro` | 릴리스 노트, 위험 감사, 회고 — 이름을 불러야만 돕니다 |

`install`이나 `update` 뒤의 첫 대화는 `onboard`로 시작합니다. 프로젝트를 읽고, 사람에게 묻고, `AGENTS.md`의 프로젝트 절을 쓰거나 정리합니다.

## install이 프로젝트에 더하는 것

```
<project>/
├── AGENTS.md            위임 표, 사람이 하는 일, 배치(reins) + 프로젝트의 절
├── CLAUDE.md            @AGENTS.md
├── .agents/             커밋
│   ├── skills/          스킬(full이면 references/도)
│   ├── spec/            spec과 plan, 작업 하나에 폴더 하나
│   ├── knowledge/       남겨 둘 결정
│   └── harness/         bindings.yaml(모델, 모드, 판), gates.yaml, run-gates.sh, 템플릿
├── .claude/             커밋: skills/, settings.json(deny 규칙), agents/rs-*.md(full)
└── .loctx/              gitignore: intent/, ROADMAP.local.md, history/, reports/, 개인 설정
```

훅 도구(husky, lefthook, pre-commit)에는 단계마다 한 줄, `sh .agents/harness/run-gates.sh pre-commit`(그리고 `pre-push`)이 들어갑니다. `install`이 제안하고, `--hooks`를 주면 husky에 넣습니다.

## 시작하기

설정할 저장소의 루트에서 실행합니다(Node 22 이상).

```sh
npx @bluenyang/reins install --dry-run   # 무엇을 쓸지 보기
npx @bluenyang/reins install             # 묻고 나서 하네스 배치
npx @bluenyang/reins config              # 모델과 역할, 에이전트 도구, 모드, 판, gate
```

그다음 저장소에서 에이전트를 여세요. `AGENTS.md`의 온보딩 표시가 첫 대화를 시작합니다. Claude Code에서는 플러그인이 같은 명령을 보여 줍니다.

```
/plugin marketplace add bluenyang/reins
/plugin install reins@bluenyang
/reins:reins-setup
```

## 명령

| 명령 | 하는 일 |
|---|---|
| `install` | 하네스 배치, 판 묻기, gate를 찾고 area 제안, 훅 줄 제안, 온보딩 표시(`--mode`, `--profile`, `--hooks`, `--dry-run`, `--json`) |
| `migrate` | 이전 하네스나 `.ai/` 작업 공간을 이 배치로 옮김(`--legacy`, `--dry-run`) |
| `update` | 패키지의 하네스를 다시 적용하고, 손으로 고친 파일은 덮어쓰기 전에 물으며(`--force`), 이전 설치를 올림(`--yes`, `--dry-run`) |
| `config` | 터미널에서는 화면: 모델과 역할, 에이전트 도구, 모드, 판, 감사 모델, gate. 화면 없이는 `config bindings`와 `config gates`에 플래그를 줌 |

**0.3에서 `update`.** `roadmap`, `test`, `merge` 스킬을 지우고(손으로 고친 것은 남기고 알림), `AGENTS.md`에 새 블록을 쓰고, 설치된 에이전트로 판을 정하고(`rs-*` 에이전트가 있으면 `full`, 없으면 `light`), `gates.yaml`을 area 없이 2판으로 올리고(검사 동작은 그대로), `onboard`가 처리할 reset 표시를 남깁니다. 0.1.x나 0.2.0에서는 먼저 0.3으로 옮기고 옛 작업 파일 목록을 보여 줍니다(`--yes`면 지움).

**`config gates`.** `--refresh`는 프로젝트의 검사를 다시 찾아(스크립트의 이름과 본문, 워크스페이스, CI) 모든 gate와 후보를 상태와 근거와 함께 보여 주고, 뺄 것 후보를 맨 앞에 둡니다. 같은 목록이 `.loctx/gates-refresh.md`에 남고, `gates.yaml`은 사람이 고른 대로만 바뀝니다(`--apply <이름…|all|remove:이름>`). `--define-area <이름>=<글롭,…>`, `--area <gate>=<area,…>`, `--on <gate>=<단계,…>`로 area와 단계를 정합니다.

**대체 모델.** 군이나 역할마다 하나를 정할 수 있습니다(`config bindings --fallback <군>[.<역할>]=<모델>`). 그 호출 줄이 위임 표에 들어가, 첫 모델을 부를 수 없을 때 씁니다.

## 이 저장소

```
reins/
├── cli/src/
│   ├── reins.ts         CLI 진입점
│   ├── commands/        install, migrate, update, config(과 그 화면)
│   └── lib/             AGENTS.md 블록, bindings, gate 탐색과 검사 스크립트, 생성, update 단계
├── harness/             .agents/harness/에 설치되는 것: 역할, 템플릿, 스키마, 레드라인, 모델
├── skills/              .agents/skills/에 설치되는 것(reins-setup은 플러그인용)
├── cli/test/, test/e2e/ vitest 단위 테스트와 끝단 테스트
├── docs/                설계, 기획, 로드맵, 설계 대화, 한글판
└── .agents/, .claude/   이 저장소 자신의 하네스 — reins의 첫 사용자
```

reins를 고치려면 `git clone https://github.com/bluenyang/reins.git` 뒤에 `pnpm install`, `pnpm build`를 하고 `node cli/dist/reins.js <명령>`으로 실행합니다. `pnpm check`가 lint, 포맷, 타입 검사, 테스트를 돌립니다([CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)).

## 문서

- [proposal.ko.md](proposal.ko.md): 문제, 목표, 요구
- [design.ko.md](design.ko.md): 배치, 역할, 스킬과 사람의 확인점, 파일 형식, CLI
- [ROADMAP.ko.md](ROADMAP.ko.md): 버전
- [conversation/](conversation/README.md): 메인테이너의 설계 대화를 시기별로 — 무엇을 따졌고 왜 그렇게 정했는지(규칙이 아님)
- 영문판: [README.md](../README.md), [proposal.md](proposal.md), [design.md](design.md), [ROADMAP.md](ROADMAP.md). 영문판과 한글판이 어긋나면 한글 파일이 기준입니다.

## 라이선스

MIT
