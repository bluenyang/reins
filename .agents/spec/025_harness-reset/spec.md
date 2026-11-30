---
id: 025
slug: harness-reset
version: 0.4.0
status: in-progress
intent: docs/conversation/2026-11-30_0.4-reset.md · .loctx/ROADMAP.local.md "하네스를 줄이고 사람의 확인점을 세움"
---

# 0.4 — 하네스를 덜어 내고 사람의 자리를 세운다

## 왜

allot 0.1.10에서 리뷰 → 재구현 → gate 루프가 하루 동안 커밋 139개, 리뷰 10회차, 조정 기록 72개를 만들며 6시간 넘게 돌았다. 일곱 시간에 Ultra 한 주 사용량의 25% 넘게를 썼다. 원인은 세 가지다. 리뷰에 멈추는 기준이 없었다. intent와 spec이 계약이 되어 벗어날 때마다 승인과 기록이 붙었다. 감사가 그 기록을 다시 검사했다. 그 결과 토큰을 아끼려던 하네스가 토큰을 가장 많이 쓰는 곳이 되었고, 강한 모델은 묶였고, 사람은 머지와 배포에서도 빠지고 코드도 따라가지 못했다.

0.4는 절차를 강제하는 흐름을 걷어 낸다. 필요할 때 꺼내 쓰는 스킬, 사람의 확인점 몇 곳, area로 나눈 gate만 남긴다. 설계 대화는 [2026-11-30](../../../docs/conversation/2026-11-30_0.4-reset.md)에 있다.

**버린 대안.**
- 지금의 0.4(에이전트 훅, 수정분 재리뷰 강제, 로드맵 기록 차단): 이번에 문제가 된 루프를 더 굳힌다.
- 하네스를 한 부품씩 덜어 내기(Anthropic 권고): 0.4는 한 번에 바꾼다. 대신 rc를 기준 프로젝트 복제본에 적용해 성능 저하를 확인한다(R-15).
- intent를 커밋해 공유하기: 조사한 도구 중 아이디어 단계를 커밋하는 도구가 없다. 합의된 요지만 spec 머리로 공유한다.

## 요구

### R-1 흐름 대신 스킬
순서를 강제하는 흐름 블록과 "다음 스킬" 사슬을 없앤다. 스킬은 SKILL.md 표준대로, 설명(description)을 보고 모델이 고르게 한다. 사람만 시작하는 스킬은 `disable-model-invocation: true`로 둔다.

| 스킬 | 시작 | 하는 일 |
|---|---|---|
| `intent` | 모델 | 아이디어를 이야기할 때. 관련 정보를 찾아 정리하고, 타당하지 않으면 다른 안을 낸다. 왜, 무엇을, 어떻게, 결국 어떻게 되어야 하는지 묻는다. `.loctx/intent/`에 쓴다(R-10). 사용자가 정리한 것은 `docs/ROADMAP.md`에 버전의 주요 변경으로 적는다 |
| `spec` | 모델 | 사용자가 무엇을 구현하고 싶어 할 때. intent를 묶거나 빼서 요구와 기초 설계를 쓰고, 설계 방향은 제안하고 묻는다 |
| `plan` | 모델 | 구현할 준비가 됐을 때. 하나 이상의 plan을 쓰고 **사용자에게 확인받는다**(R-3) |
| `implement` | 모델 | plan대로 구현한다. 구현 방식(직접, 서브에이전트, 다른 벤더, 병렬)은 사용자의 말을 따른다. plan과 달라지면 바꾸고 알린 뒤 완료 보고에 모은다 |
| `review` | 모델 | 첫 리뷰와 재리뷰 판단(R-4) |
| `gates` | 모델 | gate를 사람과 대화해 설계하고 정리한다(R-5) |
| `release` | **사람** | 릴리스 문서(changelog, 노트)를 쓴다. 버튼은 사람이 누른다 |
| `audit` | **사람** | 선택. 위험만 본다(R-6) |
| `onboard` | 모델 | 설치·갱신 뒤 AGENTS.md 표시 처리 |
| `retro` | **사람** | 선택. 버전이 끝난 뒤 하네스 개선과 knowledge 후보 |

없어지는 스킬: `roadmap`(→ `intent`), `test`(→ plan의 검증과 `implement`), `merge`(→ 사람). `retro`는 선택 스킬로 남는다(Q-1).

### R-2 AGENTS.md는 목차로
관리 블록은 세 개만 둔다. 맨 앞의 **위임 표**(R-9), **사람이 하는 일**(R-3, 다섯 줄 안팎), **배치**. 흐름, 승인과 기록, 멈춤 블록은 없앤다. 이 내용 가운데 필요한 것은 해당 스킬로 옮긴다. `agents-md-guide.md`에는 Anthropic과 OpenAI의 권고를 반영해 "코드로 알 수 없는 것만"을 적는다.

### R-3 사람의 확인점
- 사람이 하는 일은 다섯 가지다. 요구를 말한다. plan을 확인한다. 완료 보고를 확인한다. 머지한다. 배포한다(rc 포함).
- 이 사이에서 에이전트는 묻지 않고 진행한다. 비가역 작업, 레드라인, 사람의 커밋 의도를 모를 때(R-7)는 예외다.
- 머지와 배포의 강제는 글이 아니라 deny로 한다. `.claude/settings.json`의 reins deny에 머지, 배포 명령을 더한다(D-4).
- 머지 권한을 에이전트에게 넘기는 설정은 없앤다. `executor/deployer`는 push와 PR까지만 한다.
- plan 확인은 사용자의 말 한 줄(`agreed: {at, words}`)로 남긴다. 승인을 인용하는 `approvals:`, `waivers:`, `rev`는 없앤다.

### R-4 리뷰 기준
- 첫 리뷰는 반드시 받는다. 지정된 리뷰어(위임 표)가 PR의 diff를 본다.
- 리뷰어는 정확성만 본다. 등급은 Important(머지 전에 고칠 것), Nit, 이미 있던 문제 셋이다. 머지를 막는 것은 Important뿐이다.
- Nit와 이미 있던 문제는 고치지 않고 intent로 남긴다. 고치더라도 재리뷰하지 않는다.
- Important를 고쳤을 때, 해결을 기계적으로 증명할 수 있으면 다시 리뷰하지 않는다. 증명은 재현 테스트가 통과함, 오류가 사라짐, grep 결과, 지적한 줄 안의 국소 수정 가운데 하나다.
- 증명할 수 없으면 바뀐 부분만 한 번 다시 리뷰한다. 증명할 수 없는 경우는 범위 밖 동작이 바뀜, 설계 선택, 재현 불가, 위험 영역(인증·권한, 비밀, 마이그레이션, 돈·수치, 비가역)이다.
- 재리뷰에서도 Important가 남으면 사용자에게 보고하고 멈춘다.
- PR 본문에 "지적 → 고친 것 → 증명 또는 재리뷰" 표를 하나 둔다.

### R-5 gate를 area로 나누고 사람이 설계
- `gates.yaml` 2판(`reins/gates@2`): `areas:`(이름 → 경로 글롭 목록)를 두고, gate마다 `areas:`와 `on:`(단계 목록)을 둔다. area가 없는 gate는 늘 돈다.
- `run-gates.sh`는 단계마다 바뀐 파일을 구하고, 그 파일이 닿은 area의 gate만 돌린다(D-1).
- 설치 때의 탐색은 gate 후보와 함께 area 후보도 낸다(워크스페이스 패키지, 최상위 디렉터리, 문서).
- `gates` 스킬: gate는 사람이 에이전트와 대화해 정한다. 에이전트는 더하자는 제안보다 먼저 빼거나 오래되었거나 정리할 gate를 제안한다(늘 실패하는 것, 오래 걸리는 것, 겹치는 것, 출처가 사라진 것). 실패하는 gate를 고쳐 쓰기 전에 사용자에게 묻는다.
- 전체 검사는 CI가 한다. reins는 CI를 만들지 않는다.

### R-6 감사는 위험만, 선택
`audit.required`를 없앤다. `audit` 스킬은 사람이 시작할 때만 돌고, 위험(비밀, 레드라인, 비가역 변경, 확인되지 않은 검사)만 본다. 절차 판정, 두 번의 감사, SHA 대응표, 커밋별 검사 로그 채우기는 없앤다.

### R-7 사람의 커밋
`implement`와 `review`는 사람이 고친 곳을 확인한다. 합리적이거나 의도가 보이면 그대로 받아들인다. 오류가 보이거나 목적을 알 수 없으면 사용자에게 먼저 묻고, 그 답으로 되돌릴지 정한다. "생성 파일 손 수정은 위반"이라는 감사 규칙은 없앤다. 드리프트는 `update`가 보여 주는 것으로 충분하다.

### R-8 하네스의 두 판
`bindings.yaml`에 `profile: light | full`을 둔다. 설치할 때 묻고, `config`에서 바꾼다.
- **light**(기본): 스킬 본문(SKILL.md)만 둔다.
- **full**: 스킬마다 `references/`에 단계별 상세 절차와 파일로 주고받는 형식을 더한다. 역할 파일과 `rs-*` 에이전트도 둔다. 스킬 본문은 두 판이 같고, 차이는 progressive disclosure로 더 읽을 것이 있느냐다.

### R-9 위임 표는 AGENTS.md 맨 앞 고정 블록
위임 표를 AGENTS.md 첫 관리 블록으로 옮긴다. 개인 표는 `.loctx/delegation.local.md`에 두고, 블록 첫 줄은 "있으면 그 표가 이긴다" 한 줄이다(Q-2). 위임 표의 "how to call" 줄은 그대로 둔다.

### R-10 intent는 로컬, 요지는 spec 머리
- intent는 `.loctx/intent/<date>_<slug>.md`에 둔다. 여러 개가 쌓이고, 버리거나 고친다. 상태는 아이디어, 채택, 폐기 가운데 하나다.
- spec은 `.agents/spec/<NNN>_<slug>/spec.md`에 두고 커밋한다. 머리에 왜, 요구, 버린 대안을 둔다. plan은 같은 폴더의 `plan.md` 또는 `plan-<n>.md`에 둔다.
- 끝난 spec은 `status: done`으로 둔다. 조정 기록 `A-n`, 작업 단위 체크박스, 완료 SHA는 없다. plan과 달라진 점은 완료 보고와 PR 본문에 적는다.

### R-11 빠른 길
결함 수정이나 작은 변경은 spec과 plan 없이 바로 고치고 첫 리뷰만 받는다. 조건은 한 area 안에서 끝나고, 공개 진입점, 스키마, 의존성, 마이그레이션을 건드리지 않는 것이다. 판단은 에이전트가 하고 완료 보고에 "빠른 길"이라고 적는다.

### R-12 `update`로 옮기기
0.3.x 설치를 `update`하면 아래를 처리한다.
- 없어진 스킬을 지운다.
- AGENTS.md의 흐름, 설정, 승인, 멈춤 블록을 새 블록으로 바꾼다.
- `audit.required`를 지운다.
- `gates.yaml` 1판을 2판으로 올린다. area가 없는 gate는 늘 돌기 때문에 동작이 그대로다.
- `.agents/intent/`, `.agents/audit/`, knowledge는 지우지 않는다(기록).
- 사람 손이 필요한 정리(프로젝트 절에 남은 옛 흐름의 말, `ROADMAP.local.md`를 intent로 쪼갤지)는 `<!-- reins:reset pending -->` 표시와 할 일 목록으로 남기고 `onboard`가 처리한다.

### R-13 knowledge
형식은 그대로 둔다. 역할별 정리는 0.5로 미룬다(Q-1).

### R-14 문서
설계서 3.0(ko, en), README(ko, en), CHANGELOG, `docs/ROADMAP.md`(ko, en)의 0.4. 설계서를 코드보다 먼저, 같은 커밋에서 바꾼다(AGENTS.md).

### R-15 검증
rc 전에 로컬 빌드를 기준 프로젝트 복제본(croffle, allot, pipit-bot, pipit-music)에 install과 update로 적용하고, 각 복제본에서 작은 작업 하나를 새 흐름으로 돌려 본다. 적용 로그는 `.loctx/reports/0.4.0/apply/`에 둔다.

## 기초 설계

**D-1 바뀐 파일.** pre-commit은 `git diff --cached --name-only`, pre-push는 훅 stdin의 원격 ref와 로컬 ref 사이 diff(새 브랜치면 기본 브랜치와의 merge-base부터)로 구한다. 그 밖의 단계(`manual`, `ci`)는 모든 gate를 돌린다. 파일 목록과 글롭 대조는 POSIX sh와 awk로 한다(`*`, `**`, `?`). 어느 area에도 닿지 않는 파일만 바뀌었으면 늘 도는 gate만 돈다. 로그에는 돌린 gate와 건너뛴 gate, 그 이유를 적는다.

**D-2 gates.yaml 2판.** reins가 쓰는 블록 표기만 읽는다. 흐름 표기(`{ }`, `[ ]`)는 awk 파서를 크게 키워 받지 않는다.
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
1판의 키(`cmd`, `optional`, `order`)는 그대로다. `areas`가 없는 gate는 늘 돌고, `on`이 없으면 모든 단계에서 돈다. 읽지 못하는 모양이면 지금처럼 아무것도 돌리기 전에 멈춘다.

**D-3 스킬 파일.** 각 SKILL.md는 500줄 아래로 둔다. 여섯 절 형식, "다음 스킬", 위임 절의 고정 첫 문장은 없앤다. 스킬은 원본 `skills/`에서 `.agents/skills/`와 `.claude/skills/`로 복사하는 지금 방식을 그대로 쓴다.

**D-4 deny.** reins가 만드는 deny에 머지와 배포 명령을 더한다: `gh pr merge`, `git push`의 기본 브랜치 대상, `npm publish`, `gh release create`, `gh workflow run`. Claude Code의 글롭 한계(§6 force push)는 그대로 적는다. 다른 벤더는 스킬의 글로만 막는다.

**D-5 profile.** `profile`이 light면 `references/`를 복사하지 않고 `rs-*`를 만들지 않는다. `mode`(single, multi)와는 따로다. multi에서 light도 된다. 위임 표는 다른 벤더의 실행 줄로 충분하다.

## 사용자가 정한 것 (2026-11-30)

- **Q-1 retro와 knowledge** — "동의함": `retro`는 사람이 시작하는 선택 스킬로 남긴다(버전이 끝나면 하네스 개선과 knowledge 후보를 냄, 루프를 끝내는 의무 단계 아님). knowledge의 역할별 정리는 0.5.
- **Q-2 개인 위임 표** — "동의": 팀 표는 AGENTS.md 맨 앞 블록, 개인 표는 `.loctx/delegation.local.md`, 블록 첫 줄에 "있으면 그 표가 이긴다" 한 줄.
- **Q-3 빠른 길의 조건** — "판단에 맡기는 쪽으로": 크기 상한 없이 R-11의 조건으로 에이전트가 판단하고, 완료 보고에 "빠른 길"이라고 적는다.

## 범위 밖
- 에이전트 훅(Claude Code hooks 등)으로 절차를 강제하는 일.
- CI 생성.
- knowledge 구조 개편(0.5, Q-1).
- git 저장소가 아닌 작업 폴더 지원.
