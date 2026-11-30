# reins

[English](../README.md)

reins는 저장소의 에이전트 하네스를 관리합니다. 코딩 에이전트가 그 저장소에서 일하는 방식을 정하는 파일(`AGENTS.md`, 스킬, 역할, 모델 할당)을 설치·이전·갱신·설정하는 것이 전부입니다. reins가 설치한 것은 프로젝트가 일하는 동안 reins를 실행하지 않습니다. 검사는 프로젝트의 훅 도구가 프로젝트의 명령으로 돌리고, plan 확인과 머지, 배포는 사람이 합니다.

BlueNyang과 Team Croffle의 저장소 열두 곳이 같은 하네스 계통을 쓰면서 같은 문제를 겪었기 때문에 만들었습니다. 에이전트가 요청 밖으로 나가고, 한 세션이 구현과 판정을 함께 하고, 지식이 gitignore된 곳에서 사라지고, 사본이 서로 갈라졌습니다. 전체 목록은 [기획서](proposal.ko.md)에 있습니다.

## 상태

**0.3.4가 최신 릴리스입니다**(intent 019~024): `npx @bluenyang/reins install`. **0.4는 작업 중입니다**(spec 025, 아직 배포 전). 정해진 흐름 대신 스킬을 쓰고, 사람이 나서는 자리를 다섯 곳에 두고, gate를 area로 나누고, 위험만 보는 감사를 선택으로 둡니다. 0.4의 `reins update`가 0.3 설치를 옮깁니다. 이 문서는 0.4를 설명합니다. 0.2.0까지는 스킬과 훅이 작업 중에 `npx @bluenyang/reins`를 불렀습니다. 0.3은 그것을 없애고, `reins update`가 0.1.x·0.2.0 설치를 옮깁니다. 버전마다 바뀐 것은 [CHANGELOG.md](../CHANGELOG.md)에, 앞으로의 계획은 [로드맵](ROADMAP.ko.md)에 있습니다.

## 동작 방식

- **기본은 단일 에이전트입니다.** 에이전트 하나(PM)가 일을 합니다. 조사, 리뷰, 감사처럼 읽기 위주의 일이나 서로 독립된 기능을 나란히 만들 때는 같은 모델의 서브에이전트를 쓸 수 있습니다. 멀티는 역할군(PM, PL, Planner, Implementer, Executor, Advisor, Auditor)에 모델을 할당해 켭니다. 모델이 없는 역할군의 일은 PM이 합니다. 근거는 Anthropic의 [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)(2026-10-22)입니다.
- **흐름이 아니라 스킬입니다.** 모델이 `.agents/skills/`의 스킬을 설명을 보고 고릅니다. 보통은 intent → spec → plan → 구현 → 리뷰 순서로 가지만 순서를 강제하지 않고, 작은 수정은 빠른 길로 갑니다(spec과 plan 없이 첫 리뷰만). `AGENTS.md`에는 코드로 알 수 없는 것만 둡니다. 위임 표, 사람이 하는 일, 배치, 그리고 프로젝트 절입니다.
- **사람은 다섯 곳에서 나섭니다.** 요구를 말하고, plan을 확인하고, 완료 보고를 확인하고, 머지하고, 배포합니다(rc 포함). 그 사이에서 에이전트는 묻지 않고 진행합니다. 머지, 패키지 배포, 릴리스, 기본 브랜치나 태그로의 push는 `.claude/settings.json`에서 에이전트에게 막혀 있어서, 에이전트는 작업 브랜치를 push하고 PR을 여는 데까지만 합니다.
- **리뷰는 멈출 때를 압니다.** 첫 리뷰는 반드시 받고, 정확성만 봅니다. 머지를 막는 것은 Important뿐이고, 고친 것을 증명할 수 있으면(테스트 통과, 오류가 사라짐) 다시 리뷰하지 않습니다.
- **gate는 area로 나눕니다.** `gates.yaml`이 area와 경로를 잇고, 훅은 바뀐 파일이 닿은 area의 gate만 돌립니다. area가 없는 gate는 늘 돕니다. 전체 검사는 CI가 합니다.
- **감사는 선택입니다.** 사람이 시작할 때만 돌고, 위험만 봅니다. 비밀, 레드라인, 되돌릴 수 없는 변경, 근거 없는 검사입니다. 기록은 `.agents/audit/`에 커밋됩니다.
- **판이 둘입니다.** `light`(기본)는 스킬 본문만 두고, `full`은 단계별 참고 문서와 역할 파일, `rs-*` 에이전트를 더합니다. 작은 모델을 쓸 때를 위한 판입니다.
- **온보딩.** 설치 뒤 첫 대화에서 PM이 프로젝트를 파악하고 사용자에게 물어 `AGENTS.md`의 프로젝트 절을 씁니다.
- **파일마다 수명이 있습니다.** 파일마다 주인과 지우는 때가 정해져 있습니다.

설계는 [design.ko.md](design.ko.md)에 있습니다.

## 시작하기

설정할 저장소의 루트에서 실행합니다(Node 22 이상).

```sh
npx @bluenyang/reins install --dry-run   # 무엇을 쓸지 보기
npx @bluenyang/reins install             # 묻고 나서 하네스 배치
npx @bluenyang/reins config              # 모델과 역할, 에이전트 도구, 모드, 판, 감사
```

그다음 저장소에서 에이전트를 여세요. `AGENTS.md`의 온보딩 표시가 첫 대화를 시작합니다. Claude Code에서는 플러그인이 같은 명령을 보여 줍니다.

```
/plugin marketplace add bluenyang/reins
/plugin install reins@bluenyang
/reins:reins-setup
```

reins 자체를 개발하려면 `git clone https://github.com/bluenyang/reins.git` 뒤 `pnpm install`, `pnpm build`를 하고 `node cli/dist/reins.js <명령>`으로 실행합니다([CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)).

## 명령

| 명령 | 하는 일 |
|---|---|
| `install` | 하네스를 배치하고, 에이전트 도구를 감지하고, 판(light·full)을 묻고, 게이트를 확인하고 area를 제안하고, 검사 스크립트 `.agents/harness/run-gates.sh`(바뀐 파일이 닿은 area의 게이트를 돌리고 출력을 남김)를 쓰고 그것을 부르는 훅 한 줄을 제안하고(`--hooks`면 husky에 넣음), 온보딩 표시를 남깁니다. `--mode manual\|auto`, `--profile light\|full`, `--dry-run`, `--json` |
| `migrate` | 이전 하네스나 `.ai/` 작업 공간을 이 배치로 옮기고, 이전 `AGENTS.md`는 PM이 합치도록 따로 둡니다. `--legacy local\|committed`, `--dry-run` |
| `update` | 패키지의 하네스를 다시 적용합니다. 손으로 고친 생성 파일은 덮어쓰기 전에 묻습니다(`--force`). 0.3 설치를 0.4로 옮깁니다(손으로 고치지 않은 `roadmap`·`test`·`merge` 스킬을 지우고, `AGENTS.md`에 새 블록을 넣고, `gates.yaml`을 2판으로 올리고, 판을 지금 동작대로 적고, `onboard` 스킬이 처리할 reset 표시를 남김). 0.1.x·0.2.0 설치는 0.3으로 옮기며 옛 작업 파일을 보여 줍니다(`--yes`면 지움) |
| `config` | 터미널에서 화면: 모델과 역할, 에이전트 도구, 모드(single·multi), 판(light·full), 감사 모델. `config bindings`·`config gates`는 플래그로(`configure`는 별칭). `config gates --refresh`는 프로젝트 검사를 다시 찾아(이름과 본문, 워크스페이스, CI) 모든 게이트와 후보를 상태와 근거와 함께 보여 줍니다 — 적용됨, 적용 안 됨, 다른 것이 이미 돌림. 같은 목록을 `.loctx/gates-refresh.md`에 남기고, `gates.yaml`은 고른 대로만 바꿉니다(터미널이 아니면 `--apply <이름…|all|remove:이름>`). 게이트가 없어졌다고 판정하지 않습니다. `config gates --define-area`, `--area`, `--on`은 화면 없이 area와 단계를 정합니다. 화면의 `gates` 항목에서도 같은 일을 합니다. 군이나 역할에 대체 모델을 적을 수 있습니다(`config bindings --fallback <군>[.<역할>]=<model>`). 첫 모델을 부를 수 없을 때 쓰도록 대체 실행 줄이 위임 표에 들어갑니다 |

## 스킬

`intent`, `spec`, `plan`, `implement`, `review`, `gates`, `onboard`는 모델이 설명을 보고 고릅니다. `release`, `audit`, `retro`는 사람이 부를 때만 시작합니다. 모두 평문이고 단일과 멀티에서 같으며, full판에서는 스킬마다 단계별 참고 문서가 더 붙습니다. 0.3의 `roadmap`, `test`, `merge`는 없어졌습니다. 아이디어는 `intent`가, 테스트는 plan의 검증과 `implement`가 맡고, 머지는 사람이 합니다.

## 문서

- [proposal.ko.md](proposal.ko.md): 문제, 목표, 요구사항
- [design.ko.md](design.ko.md): 배치, 역할, 스킬과 사람의 확인점, 파일 형식, CLI
- [ROADMAP.ko.md](ROADMAP.ko.md): 버전
- [conversation/](conversation/README.md): 메인테이너의 설계 대화. 시기별로 무엇을 두고 고민했고 왜 그렇게 정했는지를 적은 것이며 규칙은 아닙니다
- 영어판: [proposal.md](proposal.md), [design.md](design.md), [ROADMAP.md](ROADMAP.md). 둘이 어긋나면 한글판이 기준입니다.

## 라이선스

MIT
