# reins

[![한국어](https://img.shields.io/badge/%ED%95%9C%EA%B5%AD%EC%96%B4-README-blue)](docs/README.ko.md)
[![npm](https://img.shields.io/npm/v/@bluenyang/reins?label=npm)](https://www.npmjs.com/package/@bluenyang/reins)
[![license](https://img.shields.io/npm/l/@bluenyang/reins)](LICENSE)
<br>
[![Node](https://img.shields.io/badge/Node-%E2%89%A522-339933?logo=nodedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)](cli/tsconfig.json)
[![pnpm](https://img.shields.io/badge/pnpm-workspace-F69220?logo=pnpm&logoColor=white)](package.json)
<br>
[![AGENTS.md](https://img.shields.io/badge/AGENTS.md-supported-555)](https://agents.md)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-SKILL.md-555)](https://agentskills.io)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-supported-D97757?logo=claude&logoColor=white)](https://code.claude.com)
[![Codex](https://img.shields.io/badge/Codex-supported-412991?logo=openai&logoColor=white)](https://developers.openai.com/codex)
[![Antigravity](https://img.shields.io/badge/Antigravity%20(agy)-supported-4285F4?logo=google&logoColor=white)](https://antigravity.google)
[![Cursor](https://img.shields.io/badge/Cursor%20Agent-supported-000000?logo=cursor&logoColor=white)](https://cursor.com)

**Keep the setup of AI-assisted projects consistent: agents do the repeating, people make the final
decisions.**

reins manages an agent harness for a repository: it installs, migrates, updates and configures the
files that tell coding agents how to work there — `AGENTS.md`, skills, roles and the model
assignment. That is all it does. Nothing reins installs runs reins while the project works: the
project's own hook tool runs the project's own checks, and a person confirms the plan, merges and
releases.

## Why

reins started from loop engineering: every stage had a command, and a person watched the loop and called
the next step. The same harness was copied by hand from project to project until the copies drifted apart,
and setting it up for a new project meant writing the same long prompt again. reins turns that into a tool
that installs, migrates and updates the harness.

Up to 0.3, reins tried to control and restrain the agents at every step, first with a verifier and then
with mandatory audits. In one project that ended in a review loop of more than six hours, and the
unnecessary reviews and audits held the models back: they asked for permission at every step even when
allowed to go on, and rewrote finished work to satisfy an audit. 0.4 goes the other way. A capable model
gets context rather than constraints, a person keeps the decisions that matter, and a small open model can
still choose the full harness.

How each of these decisions was reached is in [docs/conversation/](docs/conversation/README.md) (Korean).

## Status

**0.3.4 is the latest release.** 0.4 is on `master` and not released yet; this page describes 0.4. What
changed in each version is in [CHANGELOG.md](CHANGELOG.md), and what comes next in the
[roadmap](docs/ROADMAP.md).

```sh
npx @bluenyang/reins install
```

## How it works

- **Single agent by default.** One agent, the PM, does the work. It may use subagents of its own model for
  read-heavy work (research, review, audit) and for building independent features in parallel. Multi-agent
  work is switched on by assigning models to role groups — PM, PL, Planner, Implementer, Executor, Advisor,
  Auditor; a group without a model is done by the PM. The basis is Anthropic's
  [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (2026-10-22).
- **Skills, not a flow.** The model picks a skill in `.agents/skills/` by its description. No order is
  enforced, and a small fix takes the fast lane (no spec or plan, the first review only). `AGENTS.md` holds
  only what the code cannot tell: the delegation table, what people do, the layout and the project's own
  sections.
- **A person at five points.** A person states the requirement, confirms the plan, checks the completion
  report, merges and releases (rc included). In between the agent goes on without asking. In Claude Code, merging,
  publishing, releasing and pushing to the default branch or a tag are denied in `.claude/settings.json` (a
  guard against mistakes, not an enforcement), so an agent goes as far as pushing its work branch and opening
  the pull request.
- **One review that knows when to stop.** The first review is always done and looks at correctness only.
  Only an Important finding blocks the merge, and a fix that can be proven (a passing test, the error gone)
  is not reviewed again.
- **Gates by area.** `gates.yaml` maps areas to paths, and a hook runs only the gates of the areas a change
  touches; a gate without areas always runs, and so does every gate when `gates.yaml` itself changes. The
  full check is CI's.
- **The audit is optional.** A person starts it, and it looks at risk only: secrets, red lines, irreversible
  changes, checks without evidence.
- **Two profiles.** `light` (the default) keeps the skill bodies; `full` adds step-by-step references, the
  role files and the `rs-*` agents, for smaller models.
- **Every file has a lifetime.** Each file has an owner and a point where it is deleted.

The design is in [docs/design.md](docs/design.md).

## A piece of work, start to end

1. **Idea.** You say what you want. The agent (skill `intent`) looks it up, asks why, what and how, says so
   when it sees a better way, and keeps the note in `.loctx/intent/`. Settled items go to `docs/ROADMAP.md`.
2. **Spec.** When you want something built, `spec` bundles the intents into requirements and a basic
   design in `.agents/spec/<NNN>_<slug>/spec.md`, and asks you about the direction of the design.
3. **Plan — you confirm.** `plan` writes one or more plans: the files, the order, the risks and threats, how
   it will be verified and what you should watch. Nothing is built until you confirm.
4. **Build.** `implement` follows the plan in the way you asked (itself, subagents, another vendor's model,
   in parallel). Where the plan turns out wrong, it changes course and tells you.
5. **Pull request and the first review.** The agent pushes the work branch, opens the pull request with a
   completion report (what changed, the structure, what differs from the plan, the verification with log
   paths) and has it reviewed once.
6. **You merge and release.** The merge and every release, rc included, are yours.

A defect fix or a small change inside one area skips 2 and 3: the agent fixes it, gets the first review and
says "fast lane" in the report.

## Using the skills

After installation, talk to the agent as usual; it picks a skill when your words match its description.
You can also name one, for example `/intent` in Claude Code.

Codex, Antigravity (`agy`) and Cursor Agent list the skills in `.agents/skills/` as their own, as Claude
Code does (checked with each on 2026-11-30), and each can be given a role through its command line in the
delegation table. What reins writes for Claude Code alone are the deny rules in `.claude/settings.json` and,
in the full profile, the `rs-*` subagents; with the others, merging and releasing are held back only by
the text of `AGENTS.md` and the skills.

| You say, for example | Skill | You get |
|---|---|---|
| "I want X, because …", "what if we …" | `intent` | questions, research, a note in `.loctx/intent/` |
| "let's build X" | `spec` | `spec.md` with requirements and a basic design, and questions |
| "ready to start", "plan it" | `plan` | `plan.md` for you to confirm |
| "go", "implement it" | `implement` | commits, a pull request, a completion report |
| "review this" (also after every push) | `review` | one review; a re-review only when a fix cannot be proven |
| "the checks are slow", "add a check" | `gates` | proposals for `gates.yaml` — removals first |
| "write the release notes", `/release` in Claude Code (likewise `audit`, `retro`) | `release`, `audit`, `retro` | release notes, a risk audit, a retrospective — they run only when you name them |

The first conversation after `install` or `update` starts with `onboard`, which reads the project, asks you,
and writes or tidies the project sections of `AGENTS.md`.

## What install adds to a project

```
<project>/
├── AGENTS.md            delegation table, what people do, layout (reins) + your project sections
├── CLAUDE.md            @AGENTS.md
├── .agents/             committed
│   ├── skills/          the skills (+ references/ in full)
│   ├── spec/            specs and plans, one folder per piece of work
│   ├── knowledge/       decisions worth keeping
│   └── harness/         bindings.yaml (models, mode, profile), gates.yaml, run-gates.sh, templates
├── .claude/             committed: skills/, settings.json (deny rules), agents/rs-*.md (full)
└── .loctx/              gitignored: intent/, ROADMAP.local.md, history/, reports/, your personal settings
```

Your hook tool (husky, lefthook, pre-commit) gets one line per stage, `sh .agents/harness/run-gates.sh
pre-commit` (and `pre-push`); `install` proposes it and adds it to husky with `--hooks`.

## Quick start

Run it from the root of the repository you want to set up (Node 22 or later):

```sh
npx @bluenyang/reins install --dry-run   # show what would be written
npx @bluenyang/reins install             # ask, then place the harness
npx @bluenyang/reins config              # models and roles, agent tools, mode, profile, gates
```

Then open your agent in the repository: the onboarding note in `AGENTS.md` starts the first conversation.
In Claude Code the plugin shows the same commands:

```
/plugin marketplace add bluenyang/reins
/plugin install reins@bluenyang
/reins:reins-setup
```

## Commands

| Command | Does |
|---|---|
| `install` | places the harness, asks the profile, finds the gates and proposes their areas, proposes the hook line, adds the onboarding note (`--mode`, `--profile`, `--hooks`, `--dry-run`, `--json`) |
| `migrate` | moves an older harness or an `.ai/` workspace onto this layout (`--legacy`, `--dry-run`) |
| `update` | re-applies the packaged harness, asks before overwriting a hand-edited file (`--force`), and moves older installs forward (`--yes`, `--dry-run`) |
| `config` | a screen on a terminal for models and roles, agent tools, mode, profile, the audit model and gates; `config bindings` and `config gates` take flags without one |

**`update` from 0.3.** It removes the `roadmap`, `test` and `merge` skills (a hand-edited one is kept and
listed), writes the new `AGENTS.md` blocks, sets the profile from the installed agents (`full` when `rs-*`
agents exist, else `light`), moves `gates.yaml` to version 2 without areas (the checks behave as before) and
leaves a reset note for `onboard`. From 0.1.x or 0.2.0 it first moves to 0.3 and lists the old working files
(`--yes` deletes them).

**`config gates`.** `--refresh` finds the project's checks again (scripts by name and body, workspaces, CI)
and lists every gate and candidate with its state and reasons, removal candidates first; the same list goes
to `.loctx/gates-refresh.md`, and `gates.yaml` changes only as you pick (`--apply <name…|all|remove:name>`).
`--define-area <name>=<glob,…>`, `--area <gate>=<area,…>` and `--on <gate>=<stage,…>` set areas and stages.

**Fallback models.** A group or a role may name one (`config bindings --fallback <group>[.<role>]=<model>`);
its call line goes into the delegation table, for when the first model cannot be called.

## This repository

```
reins/
├── cli/src/
│   ├── reins.ts         the CLI entry
│   ├── commands/        install, migrate, update, config (and its screens)
│   └── lib/             AGENTS.md blocks, bindings, gate discovery and the gate script, generation, update steps
├── harness/             what is installed into .agents/harness/: roles, templates, schemas, red lines, models
├── skills/              what is installed into .agents/skills/ (reins-setup is the plugin's)
├── cli/test/, test/e2e/ vitest unit and end-to-end tests
├── docs/                design, proposal, roadmap, design conversations, Korean editions
└── .agents/, .claude/   this repository's own harness — reins is its first user
```

To work on reins: `git clone https://github.com/bluenyang/reins.git`, then `pnpm install`, `pnpm build`, and
run `node cli/dist/reins.js <command>`; `pnpm check` runs lint, format, typecheck and tests (see
[CONTRIBUTING.md](CONTRIBUTING.md)).

## Documents

- [docs/proposal.md](docs/proposal.md): problems, goal, requirements
- [docs/design.md](docs/design.md): layout, roles, skills and human checkpoints, file formats, CLI
- [docs/ROADMAP.md](docs/ROADMAP.md): versions
- [docs/conversation/](docs/conversation/README.md): the maintainer's design conversations, period by period — what was weighed and why, not rules (in Korean only)
- Korean editions: [README.ko.md](docs/README.ko.md), [proposal.ko.md](docs/proposal.ko.md), [design.ko.md](docs/design.ko.md), [ROADMAP.ko.md](docs/ROADMAP.ko.md). Where an English and a Korean edition disagree, the Korean file wins.

## License

MIT
