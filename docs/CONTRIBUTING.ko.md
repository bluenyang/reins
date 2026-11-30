# reins에 기여하기

[English](../CONTRIBUTING.md)

reins는 BlueNyang이 BlueNyang과 Team Croffle의 저장소를 위해 만듭니다. 이슈와 풀 리퀘스트를
환영합니다. 이 문서는 사람이든 에이전트든 이 저장소에서 일하는 방식을 설명합니다.

## 이 저장소는 자기가 배포하는 하네스를 따릅니다

변경은 [design.ko.md](design.ko.md) §3의 스킬과 사람의 확인점을 따릅니다(R66). 보통은 다음 순서로 가지만
강제하지는 않습니다.

1. **Intent** — 아이디어를 이야기하며 `.loctx/intent/`(이 머신에만 있음)에 적습니다. 메인테이너가 정리한
   것은 버전의 주요 변경으로 `docs/ROADMAP.md`에 올립니다. 보통은 이슈로 제안하면 됩니다.
2. **Spec** — `.agents/spec/<NNN>_<slug>/spec.md`에 왜 하는지, 요구 `R-n`, 기초 설계 `D-n`, 버린 대안을
   적습니다.
3. **Plan** — 같은 폴더의 `plan.md`나 `plan-<n>.md`에 바꿀 파일과 순서, 위험, 검증을 적습니다. plan마다
   메인테이너가 확인하고, 그 말을 `agreed: { at, words }`로 남깁니다.
4. **구현과 리뷰** — 의미 있는 단위로 커밋하고, 커밋마다 `pnpm check`를 통과합니다. PR diff로 첫 리뷰를
   받고, 고친 것을 증명할 수 없을 때만 한 번 더 받습니다.
5. **머지와 배포** — 메인테이너가 합니다.

작은 수정(결함, 오타, 깨진 링크)은 한 area 안에서 끝나고 공개 진입점, 스키마, 의존성, 마이그레이션을
건드리지 않으면 빠른 길로 갑니다. spec과 plan 없이 첫 리뷰만 받습니다. 이 저장소가 자기 하네스를 0.4로
옮기기 전까지는(0.4.0 rc 뒤 `reins update`로) `AGENTS.md`에 0.3 흐름이 남아 있습니다. 그동안은
`AGENTS.md`를 따릅니다.

## 준비

Node 22 이상과 pnpm이 필요합니다. 개발(vitest 5)에는 Node 22.12 이상이 필요하고, CLI 자체는 Node 22 어디서든 돌아갑니다.

```sh
pnpm install     # husky 훅도 함께 설치됩니다
pnpm check       # lint(oxlint), 포맷 검사(oxfmt), 타입 검사, 테스트(vitest)
pnpm build       # cli/src → cli/dist
```

훅은 `pnpm check`를 실행합니다. 훅을 우회하지 마세요(`--no-verify`).

## 규칙

- **설계가 먼저입니다.** 기준은 `docs/design.md`입니다. 코드가 설계와 달라져야 하면 같은 커밋에서
  `docs/design.ko.md`와 `docs/design.md`를 먼저 고칩니다(R45).
- **배포되는 것**(CLI, 생성기, 검사, 빌드 산출물)은 **TypeScript**로 쓰고, Python이 필요 없어야 합니다(R65). 개발·테스트·편집용 스크립트는 Python이어도 됩니다. ESM, Node 22 이상입니다.
- **브랜치**는 `master`에서 `type/topic`으로 따고, rebase한 뒤 fast-forward로 병합합니다.
  `master`에 직접 커밋하지 않습니다.
- **커밋**은 끝난 단위마다 하나씩 하고, 커밋마다 `pnpm check`를 통과해야 합니다. 메시지는
  `type(scope): title`, 한 줄 요약, 불릿 순서입니다. 스테이징은 경로를 지정해서 합니다.
- **하네스 원본**은 `harness/`와 `skills/`에 있습니다. 이 저장소에 설치된 사본은 설치한 reins로만
  바꾸고(`reins update`, `reins config`), 그 변경은 따로 커밋합니다. 0.4.0 rc가 나오면 0.4로 옮깁니다.
- **문서**는 영어가 기본이고 한국어판(`*.ko.md`)을 함께 두며 서로 링크합니다(R67).
- **비밀 정보** — `.env`, `.env.*.local`, `secrets/**`, `*.properties`, `*.key`, `*.pem`은 읽지도
  커밋하지도 않습니다.
- `.loctx/`는 로컬 작업 공간이며 커밋하지 않습니다.

## 풀 리퀘스트

어떤 intent나 이슈를 위한 것인지, 무엇이 바뀌었는지, 어떻게 검증했는지 적어 주세요. 게이트
출력은 요약하지 말고 그대로 붙여 주세요. 작업은 `type/topic` 브랜치와 PR로만 `master`에 들어가며, `master`에 직접 push하지 않습니다. deployer(또는 메인테이너)가 작업 브랜치를 push하고 PR을 연 뒤 `gh pr checks --watch`로 기다립니다.
에이전트는 머지하지 않습니다. 메인테이너가 필수 체크가 모두 초록일 때만 `gh pr merge --rebase
--delete-branch`로 머지합니다. 빨간 체크는 머지하지 않습니다. 릴리스는
메인테이너가 결정하며, stable 릴리스는 언제나 명시적인 결정이 있어야 합니다.

## 릴리스

릴리스는 GitHub Actions의 **publish**(`.github/workflows/publish.yml`)로 합니다. 먼저
`CHANGELOG.md`를 고칩니다. rc는 버전의 plan을 마치면 메인테이너가
`version=<V>-rc.<N>`으로 실행합니다(위험 감사를 원하면 그 전에). rc 뒤 수정은 안정화이고, 그 뒤 다음
rc를 냅니다. stable은 메인테이너가 지시할 때만 `version=<V>`로 실행하며 현재
`master` 헤드에 `v<V>-rc.*` 태그가 있어야 합니다(`dry_run`은 검사와 패키징만 합니다). 전체 게이트를 돌리고, 토큰 없이 trusted publishing으로 npm에 **staged**로 올린 뒤, 버전을 커밋하고
태그를 붙입니다. 메인테이너가 2FA로 승인해야(npmjs.com → Staged Packages, 또는
`npm stage approve <stage-id>`) 실제로 배포됩니다. GitHub Releases는 쓰지 않습니다.

## 라이선스

기여한 내용은 [MIT 라이선스](../LICENSE)로 배포되는 데 동의한 것으로 봅니다.
