---
spec: 025
plan: 1
title: area별 gate
from: R-5, D-1, D-2
agreed: { at: 2026-11-30, words: "진행" }
---

# plan 1 — area별 gate

## 바꿀 파일과 순서
0. **설계서 3.0 먼저** (ko, en, plan 1·2·3 공통, 첫 커밋). `docs/design.ko.md`, `docs/design.md`를 spec 025대로 다시 쓴다. §3 흐름과 감사는 줄이고 §5 `gates.yaml`과 §6 검사 스크립트는 2판으로 바꾼다. 분량을 크게 줄이는 것이 목표다.
1. `cli/src/lib/gate-script.ts`: `AWK` 파서가 `areas:`(이름 아래 `    - <glob>`)와 gate의 `areas`, `on` 목록을 읽게 한다. `renderGateScript()`에는 바뀐 파일을 구하는 부분을 넣는다. pre-commit은 `git diff --cached --name-only`, pre-push는 stdin의 ref 쌍, 새 브랜치면 기본 브랜치와의 merge-base를 쓴다. 그 밖의 단계는 전부 돌린다. 글롭 대조(`*`, `**`, `?`)와 "돌림/건너뜀 + 이유" 로그도 넣는다. `requiredGates()`가 같은 판정을 TS로 따라 하게 한다.
2. `cli/src/commands/install.ts` `buildGates()`: `reins/gates@2`를 쓴다. area 후보는 `detect.ts`와 `detect-workspaces.ts`에서 낸다. 워크스페이스 패키지마다 하나, 최상위 소스 디렉터리, 문서를 후보로 하고, 탐색한 gate에 그 출처의 area를 단다.
3. `gate-refresh.ts`, `configure.ts`, `config-gates.ts`: area를 보여 주고 고르는 화면과 플래그(`config gates --area …`)를 만든다. refresh 목록(`.loctx/gates-refresh.md`)의 맨 앞에는 "뺄 것 후보"를 둔다. 늘 실패하는 것, 출처가 사라진 것, 겹치는 것이 여기에 든다.
4. `skills/gates/SKILL.md`(새 스킬): 사람과 대화해 gate를 설계한다. 정리 제안을 먼저 하고, 실패하는 gate를 고치기 전에 묻는다. 고친 내용은 `gates.yaml`의 커밋 하나로 남긴다.
5. 테스트: `cli/test/gate-script.test.ts`(stage별 바뀐 파일, area 대조, 빈 diff, 이름에 공백이 든 파일, 1판 파일), `gate-detect.test.ts`(area 후보), `gate-refresh.test.ts`, `install.test.ts`.

## 위험
- **awk 이식성.** macOS awk, mawk, busybox에서 `**` 글롭과 목록 읽기가 다르게 동작할 수 있다. 대조는 awk 정규식으로 바꿔 하고, CI 매트릭스(Linux, macOS, Windows)에서 같은 테스트를 돌린다.
- **pre-push stdin.** 새 브랜치(`0000…`)이거나 삭제 push거나 여러 ref를 한 번에 올릴 때가 있다. 판정이 애매하면 전부 돌린다.
- **파일 이름.** 공백이나 줄바꿈이 든 경로가 있다. `-z`로 받아 처리하고, 처리할 수 없으면 전부 돌린다.

## 위협
- **필요한 gate가 조용히 빠지는 것**이 가장 큰 위협이다. area 설정이 잘못되면 검사 없이 커밋된다. 대응은 셋이다. 첫째, 판단할 수 없으면 언제나 "전부 돌림"으로 간다. 둘째, 로그에 건너뛴 gate와 이유를 남긴다. 셋째, 전체 검사는 CI가 한다.
- **에이전트가 area를 좁혀 gate를 피하는 것.** `gates.yaml`의 변경은 따로 커밋하고, 그 커밋을 사람이 보게 한다(스킬과 완료 보고).

## 검증
- `pnpm check` 통과.
- 새 단위 테스트로 위 경우를 하나씩 확인한다. 경우마다 "돌린 gate 목록"을 기대값과 비교한다.
- 임시 git 저장소에서 문서만 바꾼 커밋, cli를 바꾼 커밋, 새 브랜치 push를 실제 husky 훅으로 돌리고 로그를 `.loctx/reports/0.4.0/`에 남긴다.
- 1판 `gates.yaml`을 그대로 둔 저장소에서 동작이 지금과 같음을 확인한다(모든 gate가 돈다).

## 사람이 볼 점
- 이 저장소의 `gates.yaml`을 area로 나눈 첫 안. 무엇을 어느 단계로 옮길지(예: test와 build를 pre-push로)는 사람이 정한다.
- 어느 area에도 닿지 않는 파일만 바뀌었을 때 늘 도는 gate만 돌린다는 기본값.
