---
spec: 025
plan: 3
title: update로 옮기기, 문서, 적용
from: R-12, R-13, R-14, R-15
agreed: { at: 2026-11-30, words: "진행" }
---

# plan 3 — `update`로 옮기기, 문서, 실제 저장소 적용

## 바꿀 파일과 순서
1. `cli/src/commands/update.ts`: `planLegacy()` 옆에 `planReset(root, pin)`을 더한다. `install.yaml`의 pin이 0.3.x면 돈다. 하는 일은 다음과 같다.
   - 없어진 스킬(`roadmap`, `test`, `merge`)을 `.agents/skills/`에서 지운다. 지금은 아무것도 지우지 않는다.
   - 손으로 고친 스킬이면 지우기 전에 보여 주고 확인받는다.
   - 옛 블록을 지우고 새 블록을 넣는다(plan 2의 `applyBlocks`).
   - `bindings.yaml`의 `audit.required`를 지운다.
   - `gates.yaml` 1판을 2판으로 올린다. `areas`를 넣지 않으므로 동작은 같다. 보고에 "area는 `gates` 스킬이나 `config gates`로"를 적는다.
   - `<!-- reins:reset pending -->`과 할 일 목록을 둔다. 할 일은 프로젝트 절에 남은 옛 흐름의 말을 정리하는 것, `ROADMAP.local.md`를 intent로 쪼갤지 묻는 것, gate를 area로 나눌지 묻는 것, profile을 확인하는 것이다.
   - `.agents/intent/`, `.agents/audit/`, knowledge, `.loctx/`는 건드리지 않는다.
   다시 돌려도 결과가 같아야 한다.
2. `agents-md.ts`: `placeNote()`에 `reset`을 더한다. `skills/onboard`가 `reset` 표시를 처리하게 한다.
3. `harness/CHANGELOG.md`, `CHANGELOG.md`: 0.4.0 항목. `update` 보고에 버전별로 보인다.
4. 문서: `README.md`와 `docs/README.ko.md`의 "How it works"와 "Skills", `docs/ROADMAP*.md` 상태, `CONTRIBUTING.md`의 흐름을 설명한 부분.
5. 테스트: `update.test.ts`에 0.3.4 설치 → 0.4 update 경우를 더한다(스킬 삭제, 블록 교체, gates 2판, reset 표시, 두 번 돌려도 같음, 손 수정 스킬). e2e에도 같은 경우를 하나 둔다.
6. **적용(R-15)**: rc 전에 로컬 빌드를 기준 프로젝트 복제본 넷(`../croffle`, `../allot`, `../pipit-hub/pipit-bot`, `../pipit-hub/pipit-music`)에 `update`로 적용한다. 원본은 건드리지 않는다. 복제본마다 작은 작업 하나를 새 흐름으로 돌려 본다(빠른 길 하나, plan이 있는 작업 하나). 로그는 `.loctx/reports/0.4.0/apply/`에 둔다.
7. **이 저장소**: 0.4.0 rc가 나온 뒤 설치한 사본으로 `reins update`를 돌려 따로 커밋한다(레드라인). `reset` 표시를 따라 AGENTS.md 프로젝트 절을 정리한다. 이 정리에는 사용자의 확인이 필요하다.

## 위험
- 사용자가 고친 스킬이나 블록 밖 글을 지울 수 있다. 블록 밖은 건드리지 않고, 스킬은 해시로 손 수정을 가려 확인받는다.
- 0.3.0~0.3.4의 설치 모양이 조금씩 다르다. 테스트 fixture를 0.3.0과 0.3.4 둘로 둔다.
- 진행 중인 0.3 작업이 있는 저장소가 있다(allot은 0.1.10 rc 진행 중). `update`가 옛 spec의 진행 상태를 지우지 않으므로 이어서 할 수 있다는 것을 보고에 적는다.

## 위협
- 옮긴 뒤 에이전트가 남은 옛 기록(`.agents/intent/*/spec.md`의 W-n, approvals)을 지금 규칙으로 읽을 수 있다. reset 할 일에 "옛 기록은 참고 자료"라는 줄을 넣고, 배치 블록에도 적는다.

## 검증
- `pnpm check` 통과.
- 위 update 테스트가 모두 통과한다.
- 복제본 네 곳의 적용 로그와, 각 작업에 든 시간과 토큰을 적어 0.3.4 때와 비교한다. 이 비교는 사람이 본다.
- 설계서, README, ROADMAP의 ko·en 판이 같은 말을 하는지 대조한다(knowledge `twin-check-after-last-change`).

## 사람이 볼 점
- 복제본에서 돌려 본 작업의 결과. 새 흐름이 실제로 덜 쓰는지, 작은 모델에서 full판이 버티는지.
- 이 저장소의 AGENTS.md 프로젝트 절 정리안.
- rc와 stable 배포 버튼(R-3).
