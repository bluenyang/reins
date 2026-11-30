# reins 설계서 — v3.0 (2026-11-30)

> 한글 원본. 영어판은 [`design.md`](design.md) — 둘이 어긋나면 이 파일이 기준이다. 기획서 [`proposal.ko.md`](proposal.ko.md) v1.2의 설계.
> v3.0은 0.4(spec 025)의 설계다. v2.0에서 바뀐 것은 §10에 모았다. v2.0 본문은 git 이력의 `v0.3.4` 태그에, v1.0은 `v0.2.0` 태그에 있다. 바꾼 이유는 [설계 대화 2026-11-30](conversation/2026-11-30_0.4-reset.md)에 있다.

## 0. 원칙
1. **reins는 하네스를 관리할 뿐이다.** 명령은 `install`, `migrate`, `update`, `config` 넷이다. 설치 뒤 프로젝트가 일하는 동안 어떤 훅, 스킬, 에이전트도 reins를 실행하지 않는다. 설치된 하네스는 reins와 네트워크 없이 동작한다. (R5·R7·R20·R30)
2. **검사는 프로젝트가 소유한다.** 프로젝트의 훅 도구(lefthook, husky 등)가 `.agents/harness/run-gates.sh`(§6)를 부르고, 그 스크립트는 프로젝트의 검사 명령만 돌린다. 전체 검사는 CI가 하며, reins는 CI를 만들지 않는다. (R7·R23)
3. **강제하는 흐름은 없다.** 모델이 설명을 보고 스킬을 고른다. 사람의 확인점 다섯 곳만 세우고(§3-2), 꼭 막을 것은 글이 아니라 deny와 gate로 막는다. 코드로 알 수 없는 것만 AGENTS.md에 두고 절차는 스킬로 옮기라는 Anthropic과 OpenAI의 권고를 따른다. (spec 025 R-1~R-3)
4. **감사는 선택이고 위험만 본다.** (spec 025 R-6)
5. **단일이 기본이다.** 에이전트 하나(PM)가 일하고, 멀티는 역할군에 모델을 할당해 켠다. 할당하지 않은 군의 일은 PM이 한다. (R12·R14) 근거: Anthropic, "Building agents: When to fold subagents into your main agent loop"(2026-10-22), "Building multi-agent systems: When and how to use them"(2026-01-23).
6. **파일은 만들 때 수명을 정한다.** (R15·R35)
7. **표준을 따른다.** 지시는 `AGENTS.md`, 절차는 `SKILL.md`이고, 따로 생성하는 것은 역할 에이전트 파일뿐이다. (R31·R32)
8. **커밋 경계는 이름에 있다.** `.agents/`는 커밋되고 `.loctx/`는 이 머신에만 있다. (R34·R35)

## 1. 배치
```
<project>/
├── AGENTS.md                 커밋 · 관리 블록(reins) + 프로젝트 절
├── .agents/                  커밋
│   ├── spec/<NNN>_<slug>/    spec.md · plan.md 또는 plan-<n>.md
│   ├── knowledge/
│   ├── harness/              bindings.yaml · gates.yaml · run-gates.sh · install.yaml · generated.yaml · templates/ · roles/(full)
│   ├── skills/<name>/        SKILL.md · references/(full)
│   ├── intent/               0.3까지의 기록(참고 자료)
│   └── audit/<version>.md    0.3까지의 감사와 사람이 시작한 감사의 기록
├── .claude/                  커밋 · skills/ · agents/rs-*.md(full) · settings.json
├── docs/                     ROADMAP.md 등
└── .loctx/                   gitignore · intent/ · ROADMAP.local.md · history/ · reports/ · context/ · bindings.local.yaml · delegation.local.md · gates-refresh.md
```

## 2. 역할
역할에 모델을 할당하는 것은 그 일을 어느 벤더의 어느 모델이 하는지 정하는 것이지, 에이전트 수를 정하는 것이 아니다. 역할 실행은 매번 새 컨텍스트이므로 PM은 넘길 파일과 결정을 지시문에 적고, 하위 역할은 받은 것 밖의 추정을 표시한다.

| 군 | 상세 역할 | 하는 일 |
|---|---|---|
| **PM** | — | 사용자와 대화하고 intent, spec, plan을 쓰며 일을 맡기고 다시 배정한다. 모든 보고가 PM을 거친다 |
| **PL** | control · plan-reviewer · code-reviewer · qa-plan-reviewer · doc-reviewer · retrospector · discussion | 하위 작업 조정과 보고 취합, 리뷰(리뷰어 하나), 회고, 큰 결정에서 서로 보지 않는 의견 |
| **Planner** | spec-writer · qa-designer | spec 초안, 검증 방법 |
| **Implementer** | code · qa · doc | 코드, 테스트, 문서 |
| **Executor** | tool-executor · researcher · qa-runner · deployer | 로그 요약, 읽기 전용 조사, 테스트 수행, push와 PR 열기(머지와 배포는 하지 않음) |
| **Advisor** | committee | 복잡한 요구나 사고의 해결안 |
| **Auditor** | — | 사람이 시작한 감사에서 위험만 본다 |

PL에 모델이 여럿이면 첫 모델이 control이고, 리뷰어는 control이 아닌 첫 모델(없으면 control)이다. discussion과 committee는 할당 모델 전부이고 일상 리뷰에는 쓰지 않는다. 하위 역할은 다른 모델을 직접 부르지 않는다.

**단일 모드**에서는 PM이 이 일을 한다. 읽기 위주의 일(조사, 로그 요약, 리뷰, 감사)과 독립된 기능의 병렬 구현에는 지금 대화하는 모델의 서브에이전트를 쓸 수 있다. 첫 리뷰도 그런 새 실행이 diff만 받아서 한다.

**두 판.** `bindings.yaml`의 `profile`은 `light`(기본)나 `full`이고, `mode`와는 따로다. light는 스킬 본문(SKILL.md)만 둔다. full은 스킬마다 `references/`에 작은 모델을 위한 단계별 절차와 파일로 주고받는 형식을 더하고, 역할 파일 `harness/roles/<group>.md`(상세 역할마다 `does`, `must_not`, `tools`)와 `rs-*` 에이전트도 둔다. 스킬 본문은 두 판이 같다. light에서 다른 벤더 역할은 위임 표의 실행 줄로, Claude 역할은 그 모델의 서브에이전트로 부른다.

**모든 역할이 하지 않는 일**(`harness/policy/common-red-lines.yaml`): 통과하려고만 하는 구현, 관리 블록과 생성물 손 수정, 비밀값 읽기, 훅 우회와 gate 출력 가공, 머지와 배포, 사용자 확인 없이 지난 결정 뒤집기, 거절된 제안 다시 내기, 운영 서버 조작.

## 3. 스킬과 사람의 확인점
### 3-1. 스킬
스킬은 SKILL.md 표준을 따른다. 모델은 이름과 설명을 먼저 보고, 관련이 있으면 본문을, full이면 `references/`까지 읽는다. 사람만 시작하는 스킬에는 `disable-model-invocation: true`를 달고, 그 키를 모르는 벤더를 위해 본문에도 "사람이 요청할 때만"이라고 적는다. SKILL.md는 500줄 아래의 평문이고 reins를 부르지 않는다.

| 스킬 | 시작 | 하는 일 |
|---|---|---|
| `intent` | 모델 | 아이디어를 조사해 정리하고, 타당하지 않으면 다른 안을 내고, 왜·무엇을·어떻게·결국 어떻게 되어야 하는지 묻는다. 사람이 정리한 것은 `docs/ROADMAP.md`에 적는다 |
| `spec` | 모델 | intent를 묶거나 빼서 요구와 기초 설계를 쓴다. 설계 방향은 제안하고 묻는다 |
| `plan` | 모델 | plan을 하나 이상 쓰고 사람에게 확인받는다 |
| `implement` | 모델 | 사람이 말한 방식(직접, 서브에이전트, 다른 벤더, 병렬)으로 구현하고 완료 보고를 쓴다. 빠른 길과 사람의 커밋도 다룬다 |
| `review` | 모델 | 첫 리뷰와 재리뷰 판단(§3-3) |
| `gates` | 모델 | gate를 사람과 대화해 설계하고 정리한다(§5) |
| `onboard` | 모델 | AGENTS.md의 표시를 처리한다(§5) |
| `release` | **사람** | 릴리스 문서를 쓴다. 배포 버튼은 사람이 누른다 |
| `audit` | **사람** | 선택. 위험만 본다 |
| `retro` | **사람** | 선택. 하네스 개선안과 knowledge 후보 |

흔한 길은 intent → spec → plan → implement → review이지만 순서는 강제하지 않는다. plan과 달라지면 바꾸고 알린 뒤 완료 보고에 모은다. 같은 일에서 두 번 실패하거나, 검사 출력이 비었거나 의심스럽거나, 증거 없는 통과가 보이면 멈추고 원인을 찾는다. 사람이 중단하면 재개 지점을 history에 적는다.

### 3-2. 사람의 확인점
사람이 하는 일은 다섯이다. 요구를 말하고, plan을 확인하고, 완료 보고를 확인하고, 모든 PR을 머지하고(문서와 기록 PR 포함), 배포한다(rc 포함). 그 사이에서 에이전트는 묻지 않고 진행한다. 예외는 되돌릴 수 없는 작업(기본 브랜치나 태그로의 force push, 태그 삭제, 기본 브랜치 재작성, 데이터나 운영 조작), 레드라인, 사람이 고친 곳의 의도를 모를 때(§3-5)다.

머지와 배포는 deny로 막는다(§6). 머지를 에이전트에게 넘기는 설정은 없고, 에이전트는 작업 브랜치 push와 PR까지 한다. plan 확인은 plan 프론트매터에 사람의 말 한 줄로 남긴다: `agreed: { at, words }`.

### 3-3. 리뷰 기준
첫 리뷰는 반드시 받는다. 위임 표의 리뷰어가 PR의 diff를 보고 정확성만 본다. 지적은 Important(머지 전에 고칠 것), Nit, 이미 있던 문제로 나누고, 머지를 막는 것은 Important뿐이다. Nit와 이미 있던 문제는 고치지 않고 intent로 남기며, 고치더라도 다시 리뷰하지 않는다.

Important를 고쳤을 때 재현 테스트 통과, 오류가 사라짐, grep 결과, 지적한 줄 안의 국소 수정 가운데 하나로 해결을 보일 수 있으면 다시 리뷰하지 않는다. 고친 범위 밖의 동작이 바뀌었거나, 설계를 골랐거나, 재현할 수 없거나, 위험 영역(인증과 권한, 비밀, 마이그레이션, 돈과 수치, 비가역)을 건드렸으면 바뀐 부분만 한 번 다시 리뷰한다. 거기서도 Important가 남으면 보고하고 멈춘다. PR 본문에는 "지적 → 고친 것 → 증명 또는 재리뷰" 표를 둔다.

### 3-4. 빠른 길
결함 수정이나 작은 변경은 spec과 plan 없이 고치고 첫 리뷰만 받는다. 한 area 안에서 끝나고 공개 진입점, 스키마, 의존성, 마이그레이션을 건드리지 않아야 한다. 크기 상한은 없고, 에이전트가 판단해 완료 보고에 "빠른 길"이라고 적는다.

### 3-5. 사람의 커밋
`implement`와 `review`는 사람이 고친 곳을 확인한다. 합리적이거나 의도가 보이면 받아들이고, 오류가 보이거나 목적을 모르면 먼저 물어 그 답으로 되돌릴지 정한다. 사람이 고친 코드는 오염이 아니다.

### 3-6. 감사와 회고
둘 다 사람이 시작할 때만 돈다. `audit`은 위험만 본다: 비밀, 레드라인, 되돌릴 수 없는 변경, 확인되지 않은 검사. spec, plan, git 이력, gate 로그, PR과 CI 기록을 읽고 작업 대화는 받지 않는다. PM 모델의 새 실행이나 사람이 고른 모델(`bindings.yaml`의 auditor는 권장 모델)이 하고, 위험마다의 판정과 근거 경로, 고칠 것을 `.agents/audit/<version>.md`에 쓴다. `retro`는 버전이 끝난 뒤 retrospector(없으면 PM)가 AGENTS.md, 스킬, 하네스의 개선안과 knowledge 후보를 내고, 하네스 자체에 대한 것은 reins로 가져갈 수 있게 따로 적는다. 사람이 받아들인 것만 반영하고, 끝나면 그 버전의 작업 파일을 정리한다.

## 4. 파일
YAML 프론트매터와 Markdown 본문이다. 본문은 사용자의 언어, 키는 영어다.

| 파일 | 위치 | 내용 |
|---|---|---|
| **intent** | `.loctx/intent/<date>_<slug>.md` | 아이디어 대화의 원본(조사, 반론, 질문과 답). 여러 개가 쌓이고 버리거나 고친다. `status: idea\|adopted\|dropped` |
| **spec** | `.agents/spec/<NNN>_<slug>/spec.md` | 머리에 왜, 요구, 버린 대안. 요구 `R-n`, 기초 설계 `D-n`, 물은 것과 답 `Q-n`, 범위 밖. `status: draft\|in-progress\|done` |
| **plan** | 같은 폴더의 `plan.md`, `plan-<n>.md` | 출처(R-n, D-n), 바꿀 파일과 순서, 위험, 위협, 검증, 사람이 볼 점. `agreed: { at, words }` |
| **완료 보고** | 사람에게 하는 보고와 PR 본문 | 바뀐 것, 구조 요약, plan과 달라진 점, 검증 결과와 로그 경로, 빠른 길 표시, 리뷰 표 |
| **history** | `.loctx/history/<version>.md` | 결정(`decisions:` 줄)과 재개 지점 |

토론의 원본은 커밋하지 않고, 합의된 요지만 spec 머리로 공유한다. 끝난 spec은 `status: done`으로 둔다. 작업 단위 `W-n`, 체크박스, 조정 기록 `A-n`, 완료 SHA, `approvals`, `waivers`, `rev`는 없다.

| 파일 | 만드는 쪽 | 지우는 쪽과 시점 |
|---|---|---|
| `.loctx/intent/` | `intent` | 사람 |
| spec, plan, knowledge, audit, 옛 `.agents/intent/` | 스킬(knowledge는 사람이 받아들인 것) | 지우지 않음 |
| `.loctx/history/` | 에이전트 | 지우지 않음 |
| `.loctx/reports/`(gate 로그 포함) | 그 일을 한 역할, `run-gates.sh` | `retro`가 history에 요약하고 지움. retro를 돌리지 않으면 사람 |
| `.loctx/gates-refresh.md` | `config gates --refresh` | 다음 refresh가 덮어씀 |
| `.agents/AGENTS.previous.md` | install, migrate, update | 재구성이 끝나면 에이전트 |
| `.loctx/delegation.local.md` | config, install, update | 같은 명령이, 개인 위임이 팀과 같아질 때 |
| `.loctx/context/`, `ROADMAP.local.md` | 사람, 에이전트 | 사람 |

## 5. 프로젝트 것과 툴 것의 경계
### `AGENTS.md`
관리 블록(`<!-- reins:begin <block> -->` … `<!-- reins:end <block> -->`)은 이 순서로 넷이다. **delegation**은 맨 앞이고, 첫 줄이 "`.loctx/delegation.local.md`가 있으면 그 표가 이긴다"이며, 모드와 역할별 모델, 부르는 방법(다른 벤더는 CLI 실행 줄)이 온다. **people**은 사람이 하는 일 다섯과 그 사이에서 묻지 않는다는 것, 예외다. **layout**은 폴더 구조이고, 0.3까지의 기록은 지금 규칙이 아니라 참고 자료라고 적는다. **notice**는 관리 블록을 바꾸려면 사람이 `config`나 `update`를 쓴다는 한 단락이다. `language` 블록은 프로젝트 절에 언어 절이 없을 때만 둔다. `update`는 원본이 더는 주지 않는 블록을 지우고 순서를 맞춘다. 블록 밖은 프로젝트 것이다.

프로젝트 절에 둘 것은 `.agents/harness/templates/agents-md-guide.md`가 말한다. 기준은 코드로 알 수 없는 것만이다. 목표와 범위, 스택과 명령, 관례, 레드라인을 두고, 진행 상황은 로드맵, 결정과 이유는 knowledge, 개인 메모는 `.loctx/`로 보낸다.

reins는 프로젝트 절을 고치지 않고 `<!-- reins:<표시> pending -->`과 할 일 목록만 남긴다. 다음 대화에서 에이전트가 `onboard`로 처리하고 `done`으로 바꾼다. 표시는 `onboarding`(install, migrate 뒤), `reconcile`(migrate 충돌이나 0.2.0 이하에서 옮길 때; 이전 본문은 `.agents/AGENTS.previous.md`로), `mode-changed`(모드를 바꿨을 때), `tidy`(0.3.0, 0.3.1을 올릴 때), `reset`(0.3.x를 0.4로 올릴 때, §7)이다. `onboard`는 기존 글을 가이드로 가르고, 어디로 보낼지 표로 보인 뒤 받아들인 것만 옮긴다.

### `gates.yaml`(2판)
프로젝트의 파일이다. reins는 설치 때 쓰고 `config gates`로 고치며, 사람이나 에이전트도 따로 커밋해 고칠 수 있다. 생성물이 아니어서 드리프트가 아니다.
```yaml
schema: reins/gates@2
areas:
  cli:
    - cli/**
    - package.json
  docs:
    - docs/**
    - "*.md"
gates:
  lint:
    cmd: pnpm lint
    areas:
      - cli
    on:
      - pre-commit
order:
  - lint
```
`areas:`는 이름 아래 경로 글롭(`*`, `**`, `?`) 목록이다. gate는 `cmd`(명령 하나), `optional`, `areas`, `on`(`pre-commit`, `pre-push`, `manual`, `ci`)을 갖는다. `areas`가 없는 gate는 늘 돌고, `on`이 없으면 모든 단계에서 돈다. 1판 키는 그대로이므로 1판 파일은 모든 gate가 늘 도는 파일로 읽힌다. 블록 표기만 읽고 흐름 표기(`{ }`, `[ ]`)는 받지 않는다(빈 `gates: {}`, `order: []`는 예외).

**탐색.** 설치와 `config gates --refresh`는 루트 `package.json`(없으면 Makefile), 깊이 3까지의 package.json 스크립트, Makefile 대상, go.mod, `pull_request` 워크플로의 한 줄 `run:`에서 gate 후보를 찾는다. 이름을 나눈 낱말에 `check`, `lint`, `test`, `typecheck`, `build`, `e2e`, `verify`, `ci`가 있으면 후보다. 파일을 고치는 것, 끝나지 않는 것, 설치 단계, 플랫폼 패키징은 뺀다. 다른 스크립트나 워크스페이스 러너가 이미 돌리는 후보는 그렇게 표시한다. 후보마다 상태와 정해진 근거 글을 달고, 애매하면 gate를 남긴다(값은 같은 검사를 한 번 더 도는 것뿐이다). area 후보는 워크스페이스 패키지마다 하나, 최상위 소스 디렉터리, 문서다. 패키지에서 찾은 gate에는 그 area를 달고, 루트에서 찾은 gate는 사람이 정하기 전까지 area 없이 둔다.

**`gates` 스킬.** gate는 사람이 에이전트와 대화해 정한다. 에이전트는 더하기보다 먼저 뺄 것(늘 실패하는 것, 오래 걸리는 것, 겹치는 것, 출처가 사라진 것)을 제안하고, 실패하는 gate를 고쳐 쓰기 전에 묻는다. 바꾼 것은 `gates.yaml`의 커밋 하나로 남겨, area를 좁혀 검사를 피하는 변경을 사람이 볼 수 있게 한다.

### `bindings.yaml`(2판)
```yaml
schema: reins/bindings@2
mode: single            # single | multi
profile: light          # light | full
tools: { claude: { cli: claude, use: true }, openai: { cli: codex, use: true } }
groups:                 # 적지 않은 군 = 꺼짐(PM이 함)
  pl:
    models: [ { vendor: claude, model: claude-sonnet-5-5 }, { vendor: openai, model: gpt-6.1-terra } ]
    roles: { doc-reviewer: { vendor: claude, model: claude-sonnet-5-5 } }
  implementer: { vendor: claude, model: claude-sonnet-5-5, fallback: { vendor: openai, model: gpt-6.1-terra } }
  auditor: { vendor: openai, model: gpt-6.1-sol }   # 감사 권장 모델
```
`audit.required`는 없다. 옛 파일의 그 키와 `default`(0.3.1까지의 PM 모델)는 읽되 쓰지 않는다. PM의 모델은 적지 않는다: PM은 지금 대화하는 모델이다. 상속은 상세 역할 > 군 > 꺼짐이고 vendor와 model은 한 묶음이다. `models`는 pl과 advisor만 쓴다. `fallback`은 군이나 역할에 하나만 두며, `config`가 위임 표에 실행 줄로 풀어 적는다. 역할을 부를 수 없을 때(CLI 없음, 모델 거부, 한도 초과) PM이 한 번 쓰고 보고하고, 그것도 안 되면 묻는다. 로컬 덮어쓰기 `.loctx/bindings.local.yaml`은 같은 모양으로 적은 곳만 이기고, 빈 군(`{}`)은 그 사람에게만 군을 끈다. 개인 위임이 팀과 다르면 위임 블록을 쓰는 명령이 그 표를 `.loctx/delegation.local.md`에 쓰고, 같아지면 지운다.

## 6. 생성과 드리프트
`skills/`는 `.agents/skills/`와 `.claude/skills/`로 복사한다(`references/`는 full에서만). `harness/roles/`와 bindings는 `.claude/agents/rs-<group>-<role>.md`가 되는데, full이고 multi에서 Claude 모델을 할당한 역할만이다(모델과 `tools`가 박히고, 모델이 여럿이면 번호를 붙임). 템플릿은 관리 블록이 된다. 생성물 머리에는 "generated — do not edit"를 둔다. 다른 벤더 역할은 `tools.<vendor>.cli`(없으면 `codex`, `agy`, `cursor-agent` 같은 기본 명령)의 실행 줄로 다룬다. install은 `generated.yaml`에 없는 같은 이름의 파일을 덮어쓰지 않는다.

**`.claude/settings.json`은 합친다.** reins의 것은 `permissions.deny` 규칙뿐이고, 다른 키와 항목은 순서까지 둔다. 마지막으로 쓴 규칙을 `generated.yaml`의 `owned:`에 적어, 다시 쓸 때 새 규칙을 더하고 이제 만들지 않는 규칙만 뺀다. 모양이 다르면 쓰지 않고 알린다.

**deny.** force push(`--force`, `-f`, `+` refspec)와 훅 우회(`--no-verify`, `commit -n`)를 막는다. 0.4부터 머지와 배포도 막는다: `gh pr merge`, 기본 브랜치로의 `git push`(`origin <default>`, `HEAD:<default>`; 이름은 설치 때 읽음), `npm publish`, `pnpm publish`, `yarn publish`, `yarn npm publish`, `bun publish`, 태그 push(`--tags`, `--follow-tags`, `refs/tags/*`), `gh release create`, `gh workflow run`. 이 규칙은 명령 문자열의 글롭이라 `git -C`, 변수, 별칭, 스크립트는 지나가고, reins를 돌리지 않은 클론에는 없다. 강제가 아니라 실수를 막는 장치다. 다른 벤더에는 스킬의 글로만 막는다. `--force-with-lease`는 Claude Code에서 팀 deny를 한 사람만 풀 수 없고 글롭으로 브랜치를 가를 수 없어 사람마다 정한다. `install`, `update`, `config`가 터미널에서 묻고 답을 `.loctx/bindings.local.yaml`에 두며, deny면 `.claude/settings.local.json`에 합쳐 넣는다.

**검사 스크립트.** `run-gates.sh <stage>`(POSIX sh)는 명령을 담지 않고 실행할 때마다 `gates.yaml`을 POSIX `awk`로 읽는다. Node 없이 돌고, `install`과 `update`만 이 파일을 쓴다. 읽지 못하는 모양이거나 `gates.yaml` 또는 `gates:` 절이 없으면 아무것도 돌리기 전에 `run-gates: … line <n>: <이유>`와 exit 2로 멈춘다.

바뀐 파일은 pre-commit이면 `git diff --cached --name-only`, pre-push면 훅 stdin의 로컬 ref와 원격 ref 사이(새 브랜치면 기본 브랜치와의 merge-base부터)로 구하고, 경로는 `-z`로 받는다. area와 `on`은 pre-commit과 pre-push에서만 본다. 그 밖의 단계(`manual`, `ci` 등)는 필수 gate를 모두 돌려, CI에서 gate가 조용히 빠지지 않게 한다. 훅 단계에서는 바뀐 파일을 글롭과 대조해 area가 없거나 닿은 area가 있는 gate만 돌리고, `on`에 그 단계가 없는 gate는 돌리지 않는다. 어느 area에도 닿지 않는 파일만 바뀌었으면 늘 도는 gate만 돈다. 판단할 수 없으면(기본 브랜치를 모름, 삭제 push, 다룰 수 없는 파일 이름) 모두 돌린다. `gates.yaml`이나 `run-gates.sh` 자체가 바뀌어도 모두 돌린다: area를 좁혀 gate를 피하는 변경도 모든 gate를 거친다. pre-push는 훅 stdin을 한 번 읽어 ref 쌍을 구하고, 같은 내용을 gate 명령마다 넘긴다.

순서는 `order`(없으면 `gates`의 순서)이고, `optional: true`는 건너뛰며, 명령마다 `sh -c`로 돌려 첫 실패의 종료 코드를 돌려준다. 출력은 화면과 `.loctx/reports/gates/<tree>.log`에 남는다(`<tree>`는 pre-commit이면 `git write-tree`, 그 밖은 `HEAD^{tree}`). 실행마다 머리줄 `== <시각> stage: <단계> worktree: clean|dirty`, 돌린 gate와 건너뛴 gate와 그 이유, 출력, `exit: <코드>`를 덧붙인다.

**훅.** install은 훅 도구를 감지해 단계마다 `sh .agents/harness/run-gates.sh <stage>` 한 줄을 제안한다. husky면 터미널에서 묻고 `# reins:begin hooks` 블록에 넣으며(비대화형은 `--hooks`일 때만), lefthook과 pre-commit은 그 형식의 줄을 보여 준다. 이미 그 줄이 있는 단계는 제안하지 않는다. 훅 도구가 없으면 온보딩 할 일로 남긴다. Windows에서는 `sh`가 PATH에 있어야 한다.

**드리프트.** 생성 파일을 손으로 고친 것이다. `update`가 `generated.yaml`의 해시와 비교해 보여 주고 확인받는다(비대화형은 목록과 exit 1, `--force`면 덮어씀). 훅, CI, 감사는 드리프트를 보지 않는다.

## 7. 세대 판별, migrate, 이전
세대 신호와 `.ai/` 매핑은 v1.0과 같고, 다른 하네스에서 오는 `migrate`는 재구성 표시를 둔다. 모든 이전은 멱등이다. 0.1.x와 0.2.0을 `update`하면 옛 스킬, 훅 블록, reins 훅 항목, `reins-*` 에이전트를 지우고(사용자 항목은 둠) bindings를 2판으로 올리며 재구성 표시를 둔다.

**0.3.x → 0.4.** `install.yaml`의 pin이 0.3.x면 `update`가 없어진 스킬(`roadmap`, `test`, `merge`)을 지우고(손으로 고친 것은 보여 주고 확인받음), AGENTS.md의 settings, flow, records, stops 블록을 새 블록으로 바꾸고, `audit.required`를 지우고, `gates.yaml`을 2판으로 올린다. `areas`를 넣지 않으므로 검사 동작은 같다. `.agents/intent/`, `.agents/audit/`, knowledge, `.loctx/`는 건드리지 않으므로 진행 중이던 옛 spec도 이어 갈 수 있다. 사람 손이 필요한 정리는 `<!-- reins:reset pending -->`과 할 일 목록으로 남긴다: 프로젝트 절에 남은 옛 흐름의 말 정리, `ROADMAP.local.md`를 intent로 쪼갤지, gate를 area로 나눌지, profile 확인(`update`는 `rs-*` 에이전트가 있는 설치에 `profile: full`을, 없는 설치에 `light`를 써서 지금 동작을 지킨다), 옛 기록은 참고 자료라는 것. 옛 기록을 저장소에서 지울지는 사람에게 묻는다. 지우기 전에 열린 브랜치와 PR의 spec을 그 브랜치에서 `.agents/intent/`에서 `.agents/spec/`으로 옮기고(아니면 그 PR을 머지할 때 폴더가 되살아나거나 충돌한다), 진행 중인 일에 필요한 것은 `.loctx/intent/` 메모로 옮기고, 기록을 가리키는 링크는 기록이 있던 마지막 커밋으로 고정하며, `.agents/audit/`는 `.gitkeep`과 함께 남긴다. reset 표시는 tidy 표시처럼 다른 일을 막지 않는다. 에이전트는 다음 대화를 시작할 때 이 정리를 먼저 제안하고, 사람이 다른 일을 요청하면 그 일을 하면서 정리가 남아 있다고 한 번 알린다(onboarding과 reconcile은 여전히 먼저 한다). 그 표시가 pending인 동안에는 pin이 0.4여도 다음 `update`가 같은 정리를 이어 가므로, 손으로 고쳐 남겨 둔 옛 스킬도 `--force`로 지울 수 있다. 손 수정은 0.3이 배포한 스킬의 해시와 비교해 가린다. 프로젝트가 블록과 같은 제목의 절(예: `## Layout`)을 이미 갖고 있으면 그 블록은 두지 않고 보고에 적는다.

## 8. knowledge
`.agents/knowledge/<date>_<slug>.md`의 형식(결정, 이유, 적용, 바뀌면)은 그대로다. `retro`나 사람의 요청에서 두 번 이상 나온 결정이나 실패를 후보로 내고(같은 항목이 있으면 갱신을 제안), 사람이 받아들이면 쓴다. 찾기는 `grep -l 'decisions:.*<keyword>' .loctx/history/* .agents/knowledge/*`이다. 감사가 의무가 아니므로 `accepted-finding`은 새로 제안하지 않고, 있는 항목은 둔다. 역할별 정리는 0.5로 미룬다.

## 9. CLI와 플러그인
`npx @bluenyang/reins` — 네 명령. `install`, `migrate`, `update`는 `--dry-run`, 넷 모두 `--json`을 받는다. TS, Node ≥ 22, 배포물에 Python은 필요 없고(R65), CLI는 모델을 부르지 않는다.
- `install [--mode manual|auto] [--hooks]`: 배치, 도구 감지, profile 묻기(비대화형은 light), gate와 area 후보, 훅 제안, 온보딩 표시. 다른 하네스 위에서는 `migrate`로 안내한다.
- `migrate [--legacy local|committed]`: 세대 판별, 이전, 재구성 표시.
- `update [--yes] [--force]`: 생성물 다시 쓰기, 손 수정 확인, 이전(§7). 보고는 고정된 버전보다 새 CHANGELOG 항목을 버전별로 보여 준다(`--json`은 `changes`와 `changesByVersion`).
- `config`: 터미널이면 화면 — `models and roles`, `agent tools`, `mode`, `profile`, `audit`(감사 권장 모델), `force push with lease (this machine)`, `gates`(gate와 area 보기와 편집, 다시 찾기). 범위는 project(`bindings.yaml`)와 local(`.loctx/bindings.local.yaml`)이다. 터미널이 아니면 플래그(`config bindings --set …`, `--fallback …`, `config gates --add …`, `--area …`, `--refresh [--apply <이름…|all>]`).
- `config gates --refresh`는 탐색을 다시 돌려 모든 gate와 후보를 상태(applied와 그 변형, not applied, already runs)와 근거와 함께 보이고, 뺄 것 후보를 맨 앞에 둔 같은 목록을 `.loctx/gates-refresh.md`에 남긴다. reins는 gate를 스스로 빼지 않고, 사람이 고르거나 `--apply`로 이름을 줄 때만 `gates.yaml`을 바꾼다.
- 생성물의 사람용 안내("설정을 바꾸려면 터미널에서 `npx @bluenyang/reins config`")는 두지만, 에이전트에게 reins 실행을 지시하는 문장은 없다. 저장소는 npm 패키지이자 설치 안내만 담은 Claude Code 플러그인이다.

## 10. v2.0에서 바뀐 것
괄호 안은 spec 025의 항목이다.

- 흐름 블록, "다음 스킬", 여섯 절 형식이 없어지고 모델이 고르는 스킬이 남았다. `roadmap`, `test`, `merge`가 빠지고 `plan`, `gates`가 생겼으며 `release`, `audit`, `retro`는 사람만 시작한다. (R-1, Q-1)
- 관리 블록은 delegation, people, layout, notice다. settings, flow, records, stops는 없다. (R-2, R-9)
- 승인 인용(`approvals`, `waivers`, `rev`)과 spec 진행/수정 대신 사람의 확인점 다섯과 plan의 `agreed`. 머지는 에이전트에게 넘길 수 없고 deny로 막는다. (R-3, D-4)
- 리뷰는 첫 리뷰 필수, Important만 막음, 증명할 수 없을 때만 재리뷰 한 번. (R-4)
- `gates.yaml` 2판의 area와 `on`, 바뀐 파일에 따른 선택, `gates` 스킬. (R-5, D-1, D-2)
- 감사는 필수 두 번에서 선택, 위험만으로. 생성 파일 손 수정은 감사 위반이 아니다. (R-6, R-7)
- `profile: light | full`. (R-8, D-5)
- intent는 `.loctx/intent/`, spec과 plan은 `.agents/spec/`. `W-n`, `A-n`은 없다. (R-10)
- 빠른 길. 회고는 선택. (R-11, Q-1)
