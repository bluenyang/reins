# reins

[한국어](docs/README.ko.md)

reins manages an agent harness for a repository: it installs, migrates, updates and configures the
files that tell coding agents how to work there — `AGENTS.md`, skills, roles and the model
assignment. That is all it does. Nothing reins installs runs reins while the project works: the
project's own hook tool runs the project's own checks, and a person confirms the plan, merges and
releases.

It exists because twelve repositories of BlueNyang and Team Croffle share one harness lineage and
its problems: agents stepping outside the request, one session that implements and also judges,
knowledge lost in gitignored space, copies that drift apart. The full list is in
[docs/proposal.md](docs/proposal.md).

## Status

**0.3.4 is the latest release** (intents 019–024): `npx @bluenyang/reins install`. **0.4 is in work** (spec 025, not released yet): skills instead of a fixed flow, five points where a person steps in, gates by area and an optional audit of risk; its `reins update` moves a 0.3 install over. This page describes 0.4. Up to 0.2.0, skills and hooks called `npx @bluenyang/reins` during work; 0.3 removes that, and `reins update` moves a 0.1.x or 0.2.0 install over. What changed in each version is in [CHANGELOG.md](CHANGELOG.md); what comes next is in the [roadmap](docs/ROADMAP.md).

## How it works

- **Single agent by default.** One agent, the PM, does the work. It may use subagents of its own model for
  read-heavy work (research, review, audit) and for building independent features in parallel. Multi-agent
  work is switched on by assigning models to role groups — PM, PL, Planner, Implementer, Executor, Advisor,
  Auditor; a group without a model is done by the PM. The basis is Anthropic's
  [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (2026-10-22).
- **Skills, not a flow.** The model picks a skill in `.agents/skills/` by its description. The usual path is
  intent → spec → plan → implement → review, but no order is enforced, and a small fix takes the fast lane
  (no spec or plan, the first review only). `AGENTS.md` holds only what the code cannot tell: the delegation
  table, what people do, the layout and the project's own sections.
- **A person at five points.** A person states the requirement, confirms the plan, checks the completion
  report, merges and releases (rc included). In between the agent goes on without asking. Merging, publishing,
  releasing and pushing to the default branch or a tag are denied to agents in `.claude/settings.json`, so an
  agent goes as far as pushing its work branch and opening the pull request.
- **One review that knows when to stop.** The first review is always done and looks at correctness only.
  Only an Important finding blocks the merge, and a fix that can be proven (a passing test, the error gone)
  is not reviewed again.
- **Gates by area.** `gates.yaml` maps areas to paths, and a hook runs only the gates of the areas a change
  touches; a gate without areas always runs. The full check is CI's.
- **The audit is optional.** A person starts it, and it looks at risk only: secrets, red lines, irreversible
  changes, checks without evidence. Its record is committed to `.agents/audit/`.
- **Two profiles.** `light` (the default) keeps the skill bodies; `full` adds step-by-step references, the
  role files and the `rs-*` agents, for smaller models.
- **Onboarding.** After installation, the first conversation reads the project, asks the user, and writes the
  project sections of `AGENTS.md`.
- **Every file has a lifetime.** Each file has an owner and a point where it is deleted.

The design is in [docs/design.md](docs/design.md).

## Quick start

Run it from the root of the repository you want to set up (Node 22 or later):

```sh
npx @bluenyang/reins install --dry-run   # show what would be written
npx @bluenyang/reins install             # ask, then place the harness
npx @bluenyang/reins config              # models and roles, agent tools, mode, profile, audit
```

Then open your agent in the repository: the onboarding note in `AGENTS.md` starts the first conversation.
In Claude Code the plugin shows the same commands:

```
/plugin marketplace add bluenyang/reins
/plugin install reins@bluenyang
/reins:reins-setup
```

To work on reins itself: `git clone https://github.com/bluenyang/reins.git`, then `pnpm install`,
`pnpm build`, and run `node cli/dist/reins.js <command>` (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Commands

| Command | Does |
|---|---|
| `install` | places the harness, detects agent tools, asks the profile (light or full), confirms gates and proposes their areas, writes the gate script `.agents/harness/run-gates.sh` (it runs the gates of the areas a change touches and keeps their output) and proposes the one hook line that calls it (`--hooks` adds it to husky), adds the onboarding note; `--mode manual\|auto`, `--profile light\|full`, `--dry-run`, `--json` |
| `migrate` | moves an older harness or an `.ai/` workspace onto this layout and keeps the previous `AGENTS.md` aside for the PM to reconcile; `--legacy local\|committed`, `--dry-run` |
| `update` | re-applies the packaged harness; asks before overwriting a generated file edited by hand (`--force`); moves a 0.3 install to 0.4 (the `roadmap`, `test` and `merge` skills out unless edited by hand, the new `AGENTS.md` blocks, `gates.yaml` version 2, the profile kept, a reset note for the `onboard` skill); moves a 0.1.x or 0.2.0 install to 0.3 and lists its old working files (`--yes` deletes them) |
| `config` | a screen on a terminal: models and roles, agent tools, mode (single or multi), profile (light or full), audit model; `config bindings` and `config gates` take flags (`configure` is an alias). `config gates --refresh` finds the project's checks again (scripts by name and body, workspaces, CI), shows every gate and candidate with its state and reasons — applied, not applied, already run by another — leaves the same list in `.loctx/gates-refresh.md`, and changes `gates.yaml` only as you pick (`--apply <name…|all|remove:name>` without a terminal); it never calls a gate gone. `config gates --define-area`, `--area` and `--on` set areas and stages without a screen; the screen has a `gates` item for the same. A group or a role may name a fallback model (`config bindings --fallback <group>[.<role>]=<model>`): its call line goes into the delegation table, for when the first model cannot be called |

## Skills

`intent`, `spec`, `plan`, `implement`, `review`, `gates`, `onboard` — the model picks them by their
description. `release`, `audit` and `retro` start only when a person asks. They are plain text, the same in
single and multi mode, and in the full profile each also has step-by-step references. 0.3's `roadmap`, `test`
and `merge` are gone: `intent` takes ideas, the plan's checks and `implement` take the tests, and a person
merges.

## Documents

- [docs/proposal.md](docs/proposal.md): problems, goal, requirements
- [docs/design.md](docs/design.md): layout, roles, skills and human checkpoints, file formats, CLI
- [docs/ROADMAP.md](docs/ROADMAP.md): versions
- [docs/conversation/](docs/conversation/README.md): the maintainer's design conversations, period by period — what was weighed and why, not rules (in Korean only)
- Korean editions: [proposal.ko.md](docs/proposal.ko.md), [design.ko.md](docs/design.ko.md), [ROADMAP.ko.md](docs/ROADMAP.ko.md). Where an English and a Korean edition disagree, the Korean file wins.

## License

MIT
