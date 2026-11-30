# AGENTS.md

<!-- reins:reset pending -->
> **Reset to 0.4 — offer this at the start of the next conversation.** It does not block other work: if the person asks for something else, do that and mention once that this is pending. reins moved this repository from the 0.3 flow to 0.4: skills picked by their description instead of a fixed flow, and a person who confirms the plan, checks the completion report, merges and releases. Run the `onboard` skill and go through these with the person: (1) old flow wording left in the project sections (stages in a fixed order, approvals, waivers, two audits, work units) — propose what to drop or rewrite; (2) whether to split `.loctx/ROADMAP.local.md` into notes under `.loctx/intent/`; (3) whether to split the gates into areas (the `gates` skill, or `reins config gates`); (4) the profile in `.agents/harness/bindings.yaml` is `full`, which keeps how the harness worked — confirm it; `reins config` changes it; (5) the records up to 0.3 (`.agents/intent/`, `.agents/audit/`) are reference material, not current rules; a spec in progress can be continued. Then change the marker above to `<!-- reins:reset done -->`.

<!-- reins:tidy done -->

<!-- reins:mode-changed done -->
<!-- reins:onboarding done -->

<!-- reins:begin delegation v=0.4.0 -->
## Delegation

If `.loctx/delegation.local.md` exists, that table wins: open it before anything else and use it instead of this one (your personal settings; `reins config --local` writes it).

Mode: **multi** — you are the PM — the model in this conversation. Hand a role its work with the list of files and decisions it needs; every report comes back to you, and a role never calls another model itself. Roles not listed are yours.

| role | model | how to call |
|---|---|---|
| pl/control | claude claude-sonnet-5-5 | subagent `rs-pl-control` |
| pl/plan-reviewer | claude claude-sonnet-5-5 | subagent `rs-pl-plan-reviewer` |
| pl/code-reviewer | openai gpt-6.1-sol | `codex exec -m gpt-6.1-sol -s read-only -` (task on stdin) |
| pl/qa-plan-reviewer | claude claude-sonnet-5-5 | subagent `rs-pl-qa-plan-reviewer` |
| pl/doc-reviewer | claude claude-sonnet-5-5 | subagent `rs-pl-doc-reviewer` |
| pl/retrospector | claude claude-sonnet-5-5 | subagent `rs-pl-retrospector` |
| pl/discussion | claude claude-sonnet-5-5 | subagent `rs-pl-discussion` |
| planner/spec-writer | claude claude-opus-5-5 | subagent `rs-planner-spec-writer` |
| planner/qa-designer | google gemini-4-argon-high | `agy -p "<task>" --model gemini-4-argon-high` |
| implementer/code | claude claude-sonnet-5-5 | subagent `rs-implementer-code` |
| implementer/qa | claude claude-sonnet-5-5 | subagent `rs-implementer-qa` |
| implementer/doc | claude claude-sonnet-5-5 | subagent `rs-implementer-doc` |
| executor/tool-executor | claude claude-haiku-5-5 | subagent `rs-executor-tool-executor` |
| executor/researcher | cursor cursor-grok-4.5-high-fast | `cursor-agent -p --model cursor-grok-4.5-high-fast "<task>"` |
| executor/qa-runner | google gemini-3.8-flash-medium | `agy -p "<task>" --model gemini-3.8-flash-medium --mode plan` |
| executor/deployer | claude claude-haiku-5-5 | subagent `rs-executor-deployer` |
| advisor/committee | claude claude-fable-5-1 | subagent `rs-advisor-committee` |

Routine review takes one reviewer; `pl/discussion` and `advisor/committee` (every listed model, without seeing each other) are for large decisions, incidents and unresolved disagreements.
<!-- reins:end delegation -->

<!-- reins:begin people v=0.4.0 -->
## What people do

- A person states the requirement, confirms the plan, checks the completion report, merges every pull request (documents and records included), and releases (rc included). A project rule that lets an agent merge does not override this.
- In between, you go on without asking, as far as pushing the work branch and opening its pull request.
- Stop and ask before an irreversible action: a force push to the default branch or a tag, deleting a tag, rewriting the default branch, data or production changes.
- Stop and ask before work that touches a red line (`.agents/harness/policy/common-red-lines.yaml`).
- Stop and ask when a change a person made has an intent you cannot tell.
<!-- reins:end people -->

<!-- reins:begin layout v=0.4.0 -->
## Layout

- `.agents/` — committed: `spec/<NNN>_<slug>/` (`spec.md`, `plan.md` or `plan-<n>.md`), `knowledge/`, `harness/` (settings, gates, templates; `roles/` in the full profile), `skills/`, `audit/<version>.md` (the audits a person asks for). `intent/` and the audits up to 0.3 are records of the old flow: reference material, not current rules.
- `.loctx/` — this machine only (gitignored): `intent/`, `ROADMAP.local.md`, `history/<version>.md`, `reports/`, `context/`, `bindings.local.yaml`, `delegation.local.md`.
- `docs/ROADMAP.md` — the public roadmap.
<!-- reins:end layout -->

<!-- reins:begin notice v=0.4.0 -->
> The blocks marked `reins:begin … reins:end` are written by reins from `.agents/harness/`. A person changes them with `reins config` or `reins update` in a terminal; do not edit them by hand. Everything outside the blocks belongs to the project, and nothing in this repository runs reins while you work.
<!-- reins:end notice -->

Working agreement for AI agents on `reins`. The `reins:` blocks below hold the flow, the delegation and the stops; this part holds what is particular to this repository.

## Project

**reins** (`@bluenyang/reins`, GitHub `bluenyang/reins`) — a tool that manages a project's agent harness:
it installs, migrates, updates and configures the engineering files (roles, flow, skills, AGENTS.md) so
the project can follow them. reins is never called while a project works.

### Goals and scope

- The goal: one harness that BlueNyang's and Team Croffle's repositories share, installed and kept current by
  reins, that works without reins and without a network once installed. This repository runs that harness itself
  and is its first user.
- What is released, what is planned and what is only an idea is not written here: `docs/ROADMAP.md` (settled),
  `.loctx/ROADMAP.local.md` (ideas), `CHANGELOG.md` (released). Why things were decided: `docs/conversation/`.
- The design document is the reference. If an implementation needs to differ, change `docs/design.ko.md`
  (and the English edition) **in the same commit** before the code.

### Stack and commands

- Node ≥ 22, pnpm, TypeScript (ESM). Lint/format: oxlint, oxfmt. Tests: vitest. Hooks: husky (`.husky/pre-commit`
  and `pre-push` call the gate script `.agents/harness/run-gates.sh`, which runs `pnpm check` and keeps its log).
- `pnpm check` — lint, format check, typecheck, tests. Run before reporting done.
- `pnpm build` — `cli/src` → `cli/dist` (the `reins` bin).
- Running reins on this repository: use an installed copy (`npm i -g @bluenyang/reins@<version>`, then `reins …`).
  `npx @bluenyang/reins` inside this repository resolves to the repository's own package and fails with
  `reins: command not found`.
- Before an rc: apply the local build to clones of the reference projects (`../croffle`, `../allot`,
  `../pipit-hub/pipit-bot`, `../pipit-hub/pipit-music`; the originals stay untouched) and keep the logs in
  `.loctx/reports/<version>/apply/` (knowledge `apply-to-real-clones-before-rc`).
- Releases: `.github/workflows/publish.yml` (`version`, `dry_run`), staged on npm until the maintainer approves it
  with 2FA. A stable version is cut only from the last rc's commit, so stable documents follow in a PR after it.

### Red lines

- Never read `.env`, `.env.*.local`, `secrets/**`, `*.properties`, `*.key`, `*.pem`. `*.example*` is fine.
- Files reins writes (`.agents/harness/`, `.agents/skills/`, `.claude/skills/`, `.claude/agents/`, the `reins:`
  blocks) change only through `reins update` or `reins config`, each in its own commit. `.agents/harness/gates.yaml`
  is the exception: it is the project's file, and a person or an agent may edit it in a commit of its own (intent 024).
- What ships (the CLI, generators and build output) is TypeScript and never needs Python (R65). Development, test,
  verification and editing scripts may use Python; do not block Python itself — target repositories may be Python
  projects.
- Run a merge as a command of its own: Claude Code's auto mode refuses a merge chained with other commands. (Which PR
  a merge instruction means is in the `merge` skill.)

## Conventions (this repository)

- Branches: `type/topic` from a freshly pulled `master`, rebase onto `master`, rebase merge. Never commit on `master`.
- Commit messages: `type(scope): title` and the `Co-Authored-By` footer. A summary line and bullets only when they say
  something the title does not; a body is never required (maintainer, 2026-11-17).
- PR bodies carry the raw check log's path and the last lines of its output.
- Public documents: English by default with a Korean `.ko.md` twin, cross-linked (R67). Exception: `docs/conversation/` (the maintainer's design conversations) is written in Korean only, with no English twin (maintainer, 2026-11-11). Korean documents for the
  user may be polished with humanize-korean; English ones are not.
- `CLAUDE.md` contains only `@AGENTS.md`.
- Before a non-trivial decision, search `.agents/knowledge/` and `grep -l 'decisions:.*<keyword>' .loctx/history/*`.

## Language

`AGENTS.md`, code, commits, `.agents/` sources: English. Documents the user reads (`intent/`, `.loctx/`,
`docs/*.ko.md`): Korean. (The `language` block is not placed because this section exists; it says the same.)
