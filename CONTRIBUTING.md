# Contributing to reins

[한국어](docs/CONTRIBUTING.ko.md)

reins is developed by BlueNyang for BlueNyang's and Team Croffle's repositories. Issues and pull
requests are welcome; this page says how work is done here, by people and by agents alike.

## The repository follows the harness it ships

Changes go through the skills and human checkpoints in [docs/design.md](docs/design.md) §3 (R66). The usual
path, which is not enforced:

1. **Intent** — an idea is talked through and noted in `.loctx/intent/` (this machine only); what the
   maintainer settles goes to `docs/ROADMAP.md` as a change of a version. An issue is the usual way to
   propose one.
2. **Spec** — `.agents/spec/<NNN>_<slug>/spec.md`: why, the requirements `R-n`, the basic design `D-n` and
   the rejected alternatives.
3. **Plan** — `plan.md` or `plan-<n>.md` in the same folder: the files to change and their order, risks and
   verification. The maintainer confirms each plan, recorded as `agreed: { at, words }`.
4. **Implement and review** — commits at meaningful units, each passing `pnpm check`; the first review of
   the PR's diff, and a second one only when a fix cannot be proven.
5. **Merge and release** — the maintainer's.

A small fix (a defect, a typo, a broken link) takes the fast lane — no spec or plan, the first review only —
when it stays within one area and touches no public entry point, schema, dependency or migration. Until this
repository moves its own harness to 0.4 (with `reins update` after the 0.4.0 rc), its `AGENTS.md` still holds
the 0.3 flow; while it does, follow `AGENTS.md`.

## Setup

Node 22 or later and pnpm. Development (vitest 5) needs Node 22.12 or later; the CLI itself runs on any Node 22.

```sh
pnpm install     # also installs the husky hooks
pnpm check       # lint (oxlint), format check (oxfmt), typecheck, tests (vitest)
pnpm build       # cli/src → cli/dist
```

The hooks run `pnpm check`. Never bypass them (`--no-verify`).

## Conventions

- **Design first.** `docs/design.md` is the reference. If code needs to differ, change
  `docs/design.ko.md` and `docs/design.md` in the same commit (R45).
- **TypeScript** for everything that ships (CLI, generators, checks, build output) — it never needs Python (R65). Development, test and editing scripts may use Python. ESM, Node ≥ 22.
- **Branches** `type/topic` from `master`, rebased, fast-forward merged. Never commit on `master`.
- **Commits** — one finished unit per commit, each passing `pnpm check` on its own. Message:
  `type(scope): title`, a one-line summary, then bullets. Stage explicit paths.
- **Harness sources** live in `harness/` and `skills/`. This repository's installed copy changes only through
  an installed reins (`reins update`, `reins config`), each in a commit of its own; it moves to 0.4 with the
  0.4.0 rc.
- **Documents** are English by default with a Korean twin (`*.ko.md`, cross-linked) (R67).
- **Secrets** — never read or commit `.env`, `.env.*.local`, `secrets/**`, `*.properties`, `*.key`,
  `*.pem`.
- `.loctx/` is a local workspace and is never committed.

## Pull requests

Describe the intent or issue it serves, what changed, and how it was verified (paste the gate
output, do not summarise it). Work reaches `master` only through a `type/topic` branch and a PR; a direct push
to `master` is not allowed. The deployer (or the maintainer) pushes the work branch, opens the PR and waits for
`gh pr checks --watch`; an agent never merges. The maintainer merges with `gh pr merge --rebase
--delete-branch` only when every required check is green. A red check is not merged. Releases are the maintainer's call; a stable release is always an explicit
decision.

## Releases

Releases go through GitHub Actions → **publish** (`.github/workflows/publish.yml`); update
`CHANGELOG.md` first. The maintainer dispatches an rc, with `version=<V>-rc.<N>`, once the version's plans are
done (an audit of risk first, if they ask for one); fixes after an rc are stabilisation, and the next rc follows. A stable release is dispatched only on the
maintainer's instruction (`version=<V>`) and needs a `v<V>-rc.*` tag at the current `master` head
(`dry_run` checks and packs only). It runs the full gate, **stages** the version on npm through trusted publishing (no token), and
commits and tags it. The version is live only after the maintainer approves it with 2FA (npmjs.com →
Staged Packages, or `npm stage approve <stage-id>`). reins has no GitHub Releases.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
