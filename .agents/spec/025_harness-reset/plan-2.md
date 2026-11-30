---
spec: 025
plan: 2
title: 스킬, AGENTS.md, 사람의 확인점, profile
from: R-1, R-2, R-3, R-4, R-6, R-7, R-8, R-9, R-10, R-11, D-3, D-4, D-5
agreed: { at: 2026-11-30, words: "진행" }
---

# plan 2 — 스킬, AGENTS.md, 사람의 확인점, profile

## 바꿀 파일과 순서
1. **스킬** `skills/`: `intent`, `spec`, `plan`(새), `implement`, `review`, `release`, `audit`, `retro`, `onboard`를 다시 쓰고, `roadmap`, `test`, `merge`를 지운다. 여섯 절 형식, "Next", 위임 절의 고정 첫 문장은 없앤다. 각 스킬은 description 하나와 짧은 본문으로 쓴다. `release`, `audit`, `retro`에는 `disable-model-invocation: true`를 단다.
   - `intent`: 조사, 반론, 질문(왜, 무엇, 어떻게, 결과)을 하고 `.loctx/intent/<date>_<slug>.md`에 쓴다. 정리된 것은 `docs/ROADMAP.md`에 올린다.
   - `spec`: 머리(왜, 요구, 버린 대안), R-n, D-n, 사용자에게 물을 것.
   - `plan`: 출처(R/D), 파일, 순서, 위험, 위협, 검증, 사람이 볼 점을 쓰고, 사용자의 확인을 `agreed:`에 한 줄로 남긴다.
   - `implement`: 사용자가 말한 구현 방식을 따른다. plan과 달라지면 알리고, 완료 보고(바뀐 것, 구조 요약, plan과 달라진 점, 검증 결과와 로그 경로)를 쓴다. 빠른 길(R-11)과 사람의 커밋(R-7)도 여기서 다룬다.
   - `review`: R-4의 기준을 담는다.
2. **full판 참조** `skills/<name>/references/procedure.md`: 작은 모델을 위한 단계별 절차, 파일로 주고받는 형식, 예시를 둔다. light는 복사하지 않는다(D-5).
3. **AGENTS.md 블록** `harness/templates/agents-md-blocks.md`: `delegation`(맨 앞), `people`(사람이 하는 일), `layout`, `notice`만 남긴다. `language`는 지금처럼 프로젝트 절이 없을 때만 둔다. `settings`, `flow`, `records`, `stops`는 없앤다. `agents-md.ts`의 `renderDelegation()`에서 감사 줄과 "required every version"을 없애고 첫 줄을 Q-2대로 바꾼다. `blocks.ts`의 `applyBlocks()`에는 upstream이 더는 주지 않는 블록을 지우는 기능과 블록 순서(delegation을 맨 앞에)를 더한다. `agents-md-guide.md`에는 "코드로 알 수 없는 것만"을 적는다.
4. **설정** `bindings.ts`, `bindings.schema.json`: `profile: light|full`(기본 light)을 더하고, `audit.required`는 읽되 쓰지 않는다. `config` 메뉴의 audit 항목은 "감사 권장 모델"로 바꾸고, `profile` 항목을 더한다. install에서는 profile을 묻는다(비대화형은 light).
5. **역할** `harness/roles/executor.md`: deployer에서 merge와 release를 뺀다. `auditor.md`는 위험만 보는 감사로 줄인다. full일 때만 `rs-*`를 만든다(`generate.ts`).
6. **deny** `generate.ts` `denyRules()`: `gh pr merge`, `npm publish`, `gh release create`, `gh workflow run`, 기본 브랜치로의 `git push`(설치 때 읽은 기본 브랜치 이름)를 더한다. `common-red-lines.yaml`에도 같은 줄을 둔다.
7. **템플릿과 스키마**: `harness/templates/{intent,spec}.md`를 새 모양으로 바꾸고 `plan.md`를 더한다. `audit.md`와 `history.md`는 줄인다. `intent`·`spec.schema.json`에서는 `approvals`, `waivers`, `rev`, W-n, A-n을 없애고 `plan.schema.json`을 더한다.
8. **테스트**: `skills.test.ts`는 다시 쓴다. 스킬 목록, frontmatter(`disable-model-invocation`), 500줄 상한, light/full 복사, 옛 형식 문장이 없음을 본다. `bindings-v2.test.ts`의 위임 표 끝줄, `blocks.test.ts`(블록 제거, 순서), `generate.test.ts`(deny 줄, full에서만 `rs-*`), `install.test.ts`, `plugin.test.ts`도 고친다.

## 위험
- 테스트를 다시 쓰면서 검사가 빠질 수 있다. 지우는 테스트는 무엇을 지키던 것인지 PR 본문에 표로 남기고, 아직 필요한 것은 새 테스트로 옮긴다.
- 기본 브랜치 push deny가 작업 브랜치 push까지 막을 수 있다. 정확한 대상(`origin <default>`, `HEAD:<default>`)만 넣고 테스트로 확인한다.
- `disable-model-invocation`은 Claude Code의 키다. 다른 벤더에서는 무시되므로 스킬 본문에도 "사람이 요청할 때만"을 적는다.

## 위협
- deny는 명령 문자열의 글롭이라 `git -C`, 스크립트, 별칭으로 피할 수 있다. 막는 장치가 아니라 실수를 막는 장치라고 설계서와 README에 적는다.
- 흐름 블록을 없애면 작은 모델이 무엇을 할지 놓칠 수 있다. full판의 references와 R-15의 적용으로 확인한다.

## 검증
- `pnpm check` 통과.
- 임시 저장소에 light와 full로 각각 install한 결과를 비교한다(파일 목록, AGENTS.md 블록 순서, deny 줄). 출력은 `.loctx/reports/0.4.0/`에 남긴다.
- 설치된 AGENTS.md의 관리 블록이 짧아졌는지 줄 수로 잰다. 지금 이 저장소의 관리 블록과 비교한다.
- Claude Code에서 `release` 스킬이 모델 목록에 뜨지 않는지 확인한다(`/` 목록으로).

## 사람이 볼 점
- 스킬 본문의 말투와 분량. 특히 `intent`가 묻는 질문들이 원하는 모양인지.
- 사람이 하는 일 블록의 다섯 줄.
- deny에 넣는 명령 목록. 빠진 배포 경로가 있는지(예: 저장소별 배포 스크립트).
