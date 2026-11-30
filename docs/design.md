# reins design — v3.0 (2026-11-30)

> English edition of [`design.ko.md`](design.ko.md); where the two disagree, the Korean file wins. The design for the requirements in [`proposal.md`](proposal.md) v1.2.
> v3.0 is the design of 0.4 (spec 025). What changed from v2.0 is collected in §10. The v2.0 text is in git history at tag `v0.3.4`, and v1.0 at tag `v0.2.0`. Why it changed is in the [design conversation of 2026-11-30](conversation/2026-11-30_0.4-reset.md) (Korean).

## 0. Principles
1. **reins only manages the harness.** It has four commands: `install`, `migrate`, `update`, `config`. Once installed, no hook, skill or agent runs reins while the project works. The installed harness works without reins and without a network. (R5, R7, R20, R30)
2. **Checks belong to the project.** The project's hook tool (lefthook, husky, …) calls `.agents/harness/run-gates.sh` (§6), and that script runs the project's check commands only. The full check is CI's job, and reins does not create CI. (R7, R23)
3. **No flow is enforced.** The model picks a skill from its description. Only five human checkpoints are set (§3-2), and what must be stopped is stopped by deny rules and gates, not by text. This follows Anthropic's and OpenAI's advice to keep in AGENTS.md only what the code cannot tell and to move procedures into skills. (spec 025 R-1 to R-3)
4. **The audit is optional and looks at risk only.** (spec 025 R-6)
5. **A single agent is the default.** One agent (the PM) does the work, and multi-agent work is switched on by assigning a model to a role group. A group without a model is done by the PM. (R12, R14) Basis: Anthropic, "Building agents: When to fold subagents into your main agent loop" (2026-10-22) and "Building multi-agent systems: When and how to use them" (2026-01-23).
6. **Every file gets a lifetime when it is created.** (R15, R35)
7. **Follow the standards.** Instructions in `AGENTS.md`, procedures in `SKILL.md`; the only files generated besides them are role agent files. (R31, R32)
8. **The commit boundary is in the name.** `.agents/` is committed and `.loctx/` stays on this machine. (R34, R35)

## 1. Layout
```
<project>/
├── AGENTS.md                 committed · managed blocks (reins) + project sections
├── .agents/                  committed
│   ├── spec/<NNN>_<slug>/    spec.md · plan.md or plan-<n>.md
│   ├── knowledge/
│   ├── harness/              bindings.yaml · gates.yaml · run-gates.sh · install.yaml · generated.yaml · templates/ · roles/ (full)
│   ├── skills/<name>/        SKILL.md · references/ (full)
│   ├── intent/               records up to 0.3 (reference material)
│   └── audit/<version>.md    audits up to 0.3 and records of audits a person starts
├── .claude/                  committed · skills/ · agents/rs-*.md (full) · settings.json
├── docs/                     ROADMAP.md, …
└── .loctx/                   gitignored · intent/ · ROADMAP.local.md · history/ · reports/ · context/ · bindings.local.yaml · delegation.local.md · gates-refresh.md
```

## 2. Roles
Assigning a model to a role decides which vendor's model does that work; it does not decide how many agents there are. Every role run starts with a fresh context, so the PM writes the files and decisions to hand over into the task, and a sub-role marks any guess beyond what it was given.

| Group | Roles | What it does |
|---|---|---|
| **PM** | — | Talks with the user, writes intents, specs and plans, hands out work and reassigns it. Every report goes through the PM |
| **PL** | control · plan-reviewer · code-reviewer · qa-plan-reviewer · doc-reviewer · retrospector · discussion | Coordinating sub-tasks and collecting reports, review (one reviewer), retrospectives, opinions on large decisions given without seeing each other |
| **Planner** | spec-writer · qa-designer | Spec drafts, verification methods |
| **Implementer** | code · qa · doc | Code, tests, documents |
| **Executor** | tool-executor · researcher · qa-runner · deployer | Log summaries, read-only research, running tests, pushing and opening PRs (never merging or releasing) |
| **Advisor** | committee | Remedies for complex requirements or incidents |
| **Auditor** | — | Looks at risk only, in an audit a person starts |

If PL has several models, the first is control, and the reviewer is the first model that is not control (control if there is none). discussion and committee are every assigned model and are not used for routine review. A sub-role never calls another model itself.

In **single mode** the PM does this work. For read-heavy work (research, log summaries, review, audit) and for building independent features in parallel, it may use subagents of the model in this conversation. The first review, too, is done by such a fresh run that receives only the diff.

**Two profiles.** `profile` in `bindings.yaml` is `light` (the default) or `full`, independent of `mode`. light keeps only the skill bodies (SKILL.md). full adds, for each skill, step-by-step procedures for small models and the formats for exchanging files under `references/`, and also keeps the role files `harness/roles/<group>.md` (`does`, `must_not`, `tools` for each role) and the `rs-*` agents. The skill bodies are the same in both. In light, another vendor's role is called through its line in the delegation table, and a Claude role through a subagent of that model.

**What no role does** (`harness/policy/common-red-lines.yaml`): implementing only to pass, editing managed blocks or generated files by hand, reading secrets, bypassing hooks or doctoring gate output, merging and releasing, reversing a past decision without the user, raising a rejected proposal again, operating production servers.

## 3. Skills and human checkpoints
### 3-1. Skills
Skills follow the SKILL.md standard. The model sees names and descriptions first, reads the body when relevant, and in full also reads `references/`. A skill only a person starts carries `disable-model-invocation: true`, and for vendors that do not know the key its body also says "only when a person asks". A SKILL.md is plain text under 500 lines and never calls reins.

| Skill | Started by | What it does |
|---|---|---|
| `intent` | model | Researches and sorts out an idea, offers another option when it does not hold up, and asks why, what, how and what it should end up as. What the person settles goes into `docs/ROADMAP.md` |
| `spec` | model | Combines or drops intents and writes the requirements and the basic design. It proposes design directions and asks |
| `plan` | model | Writes one or more plans and has the person confirm them |
| `implement` | model | Builds the way the person said (directly, subagents, another vendor, in parallel) and writes the completion report. Also handles the fast lane and human commits |
| `review` | model | The first review and the re-review decision (§3-3) |
| `gates` | model | Designs and tidies the gates in conversation with the person (§5) |
| `onboard` | model | Handles the markers in AGENTS.md (§5) |
| `release` | **person** | Writes the release documents. The person presses the release button |
| `audit` | **person** | Optional. Looks at risk only |
| `retro` | **person** | Optional. Harness improvements and knowledge candidates |

The usual path is intent → spec → plan → implement → review, but the order is not enforced. When the work departs from the plan, the agent changes it, says so, and gathers it in the completion report. Two failures on the same work, empty or doubtful check output, or a pass without evidence: stop and find the cause. When the person interrupts, the resume point goes into history.

### 3-2. Human checkpoints
A person does five things: states the requirement, confirms the plan, confirms the completion report, merges every pull request (documents and records included), and releases (rc included). In between, the agent goes on without asking. The exceptions are irreversible actions (a force push to the default branch or a tag, deleting a tag, rewriting the default branch, data or production changes), red lines, and a human edit whose intent is unclear (§3-5).

Merging and releasing are blocked by deny rules (§6). No setting hands the merge to an agent; the agent goes as far as pushing the work branch and opening the PR. The plan confirmation is recorded as one line with the person's words in the plan's front matter: `agreed: { at, words }`.

### 3-3. Review criterion
The first review is always done. The reviewer in the delegation table looks at the PR's diff for correctness only. Findings are Important (fix before the merge), Nit, or pre-existing, and only Important blocks the merge. Nits and pre-existing problems are not fixed but left as intents, and if they are fixed anyway they are not reviewed again.

When an Important finding is fixed and the fix can be shown by one of a passing reproduction test, the error gone, a grep result, or a local edit within the flagged lines, it is not reviewed again. If behaviour outside the fix changed, a design was chosen, it cannot be reproduced, or it touches a risk area (authentication and permissions, secrets, migrations, money and figures, anything irreversible), only the changed part is reviewed once more. If an Important finding remains even then, report and stop. The PR body holds one table: "finding → fix → proof or re-review".

### 3-4. Fast lane
A defect fix or small change is made without a spec or plan and gets the first review only. It must stay within one area and not touch a public entry point, a schema, dependencies or a migration. There is no size limit; the agent judges and writes "fast lane" in the completion report.

### 3-5. Human commits
`implement` and `review` check what a person changed. If it is reasonable or its intent is visible, they accept it; if it looks wrong or its purpose is unclear, they ask first and decide from the answer whether to revert. Code a person changed is not contamination.

### 3-6. Audit and retro
Both run only when a person starts them. `audit` looks at risk only: secrets, red lines, irreversible changes, unverified checks. It reads the spec, plans, git history, gate logs, PR and CI records, and never the working conversation. A fresh run of the PM's model or a model the person picks (the auditor in `bindings.yaml` is the recommended model) does it, and writes a verdict with evidence paths for each risk and what to fix into `.agents/audit/<version>.md`. `retro`, after a version ends, has the retrospector (the PM if there is none) propose improvements to AGENTS.md, skills and the harness and knowledge candidates, listing those about the harness itself apart so they can be taken to reins. Only what the person accepts is applied, and at the end the version's working files are cleaned up.

## 4. Files
YAML front matter and a Markdown body. The body is in the user's language, the keys in English.

| File | Where | Contents |
|---|---|---|
| **intent** | `.loctx/intent/<date>_<slug>.md` | The raw idea conversation (research, objections, questions and answers). Many pile up and are dropped or changed. `status: idea\|adopted\|dropped` |
| **spec** | `.agents/spec/<NNN>_<slug>/spec.md` | A head with why, the requirements and rejected alternatives. Requirements `R-n`, basic design `D-n`, questions asked and answers `Q-n`, out of scope. `status: draft\|in-progress\|done` |
| **plan** | `plan.md`, `plan-<n>.md` in the same folder | Sources (R-n, D-n), files to change and order, risks, threats, verification, what the person should watch. `agreed: { at, words }` |
| **completion report** | the report to the person and the PR body | What changed, a summary of the structure, where it departed from the plan, verification results and log paths, the fast-lane mark, the review table |
| **history** | `.loctx/history/<version>.md` | Decisions (`decisions:` lines) and resume points |

The raw discussion is not committed; only the agreed gist is shared through the spec's head. A finished spec is left at `status: done`. There are no work units `W-n`, checkboxes, adjustment records `A-n`, completion SHAs, `approvals`, `waivers` or `rev`.

| File | Created by | Deleted by, when |
|---|---|---|
| `.loctx/intent/` | `intent` | the person |
| specs, plans, knowledge, audits, the old `.agents/intent/` | skills (knowledge: what the person accepted) | never |
| `.loctx/history/` | the agent | never |
| `.loctx/reports/` (gate logs included) | the role that did the work, `run-gates.sh` | `retro`, after summarising them in history; the person if retro is not run |
| `.loctx/gates-refresh.md` | `config gates --refresh` | overwritten by the next refresh |
| `.agents/AGENTS.previous.md` | install, migrate, update | the agent, once reconciled |
| `.loctx/delegation.local.md` | config, install, update | the same commands, when the personal delegation matches the team's |
| `.loctx/context/`, `ROADMAP.local.md` | the person, the agent | the person |

## 5. The project's files and the tool's
### `AGENTS.md`
There are four managed blocks (`<!-- reins:begin <block> -->` … `<!-- reins:end <block> -->`), in this order. **delegation** comes first; its first line is "if `.loctx/delegation.local.md` exists, that table wins", followed by the mode, each role's model and how to call it (another vendor: its CLI line). **people** holds the five things a person does, that the agent does not ask in between, and the exceptions. **layout** is the folder structure and says the records up to 0.3 are reference material, not current rules. **notice** is one paragraph: to change the managed blocks, a person uses `config` or `update`. The `language` block is placed only when the project sections have no language section. `update` removes blocks the source no longer provides and puts the blocks in order. Everything outside the blocks belongs to the project.

What goes into the project sections is set out in `.agents/harness/templates/agents-md-guide.md`. The criterion is only what the code cannot tell. Goals and scope, stack and commands, conventions and red lines stay; progress goes to the roadmap, decisions and their reasons to knowledge, personal notes to `.loctx/`.

reins does not edit the project sections; it only leaves `<!-- reins:<marker> pending -->` and a to-do list. In the next conversation the agent handles it with `onboard` and changes it to `done`. The markers are `onboarding` (after install or migrate), `reconcile` (a migrate conflict, or moving from 0.2.0 or earlier; the previous text goes to `.agents/AGENTS.previous.md`), `mode-changed` (the mode was changed), `tidy` (once, when updating 0.3.0 or 0.3.1) and `reset` (updating 0.3.x to 0.4, §7). `onboard` sorts the existing text by the guide, shows in a table where each part goes, and moves only what is accepted.

### `gates.yaml` (version 2)
The project's file. reins writes it at install and changes it with `config gates`; a person or an agent may also change it in a commit of its own. It is not generated, so it is not drift.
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
`areas:` maps a name to a list of path globs (`*`, `**`, `?`). A gate has `cmd` (one command), `optional`, `areas` and `on` (`pre-commit`, `pre-push`, `manual`, `ci`). A gate without `areas` always runs, and one without `on` runs at every stage. The version 1 keys are unchanged, so a version 1 file reads as one where every gate always runs. Only block style is read; flow style (`{ }`, `[ ]`) is not accepted (except the empty `gates: {}` and `order: []`).

**Discovery.** Install and `config gates --refresh` look for gate candidates in the root `package.json` (the Makefile if there is none), package.json scripts and Makefile targets down to depth 3, go.mod, and one-line `run:` commands in `pull_request` workflows. A name is a candidate when one of its words is `check`, `lint`, `test`, `typecheck`, `build`, `e2e`, `verify` or `ci`. Scripts that rewrite files, never end, install, or package for a platform are left out. A candidate another script or a workspace runner already runs is marked so. Each candidate gets a state and a fixed reason, and when unsure the gate stays (the cost is running the same check once more). Area candidates are one per workspace package, the top-level source directories, and the documents. A gate found in a package gets that package's area; a gate found at the root stays without an area until a person decides.

**The `gates` skill.** A person decides the gates in conversation with the agent. Before proposing additions the agent proposes what to drop (always failing, slow, overlapping, source gone), and it asks before reworking a failing gate. Changes go into one commit of `gates.yaml`, so that a person can see a change that narrows an area to dodge a check.

### `bindings.yaml` (version 2)
```yaml
schema: reins/bindings@2
mode: single            # single | multi
profile: light          # light | full
tools: { claude: { cli: claude, use: true }, openai: { cli: codex, use: true } }
groups:                 # a group not written = off (the PM does it)
  pl:
    models: [ { vendor: claude, model: claude-sonnet-5-5 }, { vendor: openai, model: gpt-6.1-terra } ]
    roles: { doc-reviewer: { vendor: claude, model: claude-sonnet-5-5 } }
  implementer: { vendor: claude, model: claude-sonnet-5-5, fallback: { vendor: openai, model: gpt-6.1-terra } }
  auditor: { vendor: openai, model: gpt-6.1-sol }   # recommended audit model
```
There is no `audit.required`. That key and `default` (the PM's model up to 0.3.1) are read in old files but never written. The PM's model is not written: the PM is the model in this conversation. Inheritance is role > group > off, and vendor and model go together. Only pl and advisor use `models`. A group or role holds at most one `fallback`, which `config` spells out in the delegation table with its call line. When a role cannot be called (no CLI, the model refuses, a limit is hit), the PM uses it once and reports it, and asks if that fails too. The local override `.loctx/bindings.local.yaml` has the same shape and wins only where it says something; an empty group (`{}`) switches a group off for that person only. When a person's delegation differs from the team's, the commands that write the delegation block write that table to `.loctx/delegation.local.md`, and delete it when they match again.

## 6. Generation and drift
`skills/` is copied to `.agents/skills/` and `.claude/skills/` (`references/` only in full). `harness/roles/` and the bindings become `.claude/agents/rs-<group>-<role>.md`, only in full and only for roles assigned a Claude model in multi (with the model and `tools` fixed in, numbered when there are several models). The templates become the managed blocks. Generated files start with "generated — do not edit". Another vendor's role is handled by a call line with `tools.<vendor>.cli` (or a default command such as `codex`, `agy`, `cursor-agent`). install never overwrites a file of the same name that is not in `generated.yaml`.

**`.claude/settings.json` is merged.** reins owns only its `permissions.deny` rules; other keys and entries stay, in order. The rules it last wrote are listed in `owned:` in `generated.yaml`, so that a rewrite adds the new rules and removes only those it no longer makes. If the shape is different, it does not write and says so.

**Deny rules.** Force pushes (`--force`, `-f`, a `+` refspec) and hook bypasses (`--no-verify`, `commit -n`) are denied. From 0.4, merging and releasing are denied too: `gh pr merge`, `git push` to the default branch (`origin <default>`, `HEAD:<default>`; the name is read at install), `npm publish`, `pnpm publish`, `yarn publish`, `yarn npm publish`, `bun publish`, tag pushes (`--tags`, `--follow-tags`, `refs/tags/*`), `gh release create`, `gh workflow run`. These rules are globs over the command string, so `git -C`, variables, aliases and scripts get through, and a clone where reins never ran has none. They prevent mistakes; they do not enforce. Other vendors are held back only by the skills' text. `--force-with-lease` is decided per person, because in Claude Code one person cannot lift a team deny and a glob cannot tell branches apart. `install`, `update` and `config` ask in a terminal and keep the answer in `.loctx/bindings.local.yaml`; deny merges the rule into `.claude/settings.local.json`.

**The check script.** `run-gates.sh <stage>` (POSIX sh) holds no commands and reads `gates.yaml` with POSIX `awk` on every run. It runs without Node, and only `install` and `update` write it. If the shape cannot be read, or there is no `gates.yaml` or no `gates:` section, it stops before running anything with `run-gates: … line <n>: <reason>` and exit 2.

The changed files are `git diff --cached --name-only` at pre-commit, and at pre-push the range between the local and remote refs from the hook's stdin (from the merge-base with the default branch for a new branch), with paths read using `-z`. Areas and `on` are read only at pre-commit and pre-push. Every other stage (`manual`, `ci` and the rest) runs every required gate, so no gate drops out quietly in CI. At a hook stage the changed files are matched against the globs, and only gates without areas or with an area that was touched run; a gate whose `on` lacks the stage does not run. If only files outside every area changed, only the always-run gates run. When it cannot tell (the default branch is unknown, a delete push, a file name it cannot handle), it runs them all. It also runs them all when `gates.yaml` or `run-gates.sh` itself changed: a change that narrows an area to skip a gate goes through every gate. At pre-push the hook's stdin is read once for the ref pairs, and the same text is given to every gate command.

The order is `order` (else the order of `gates`), `optional: true` is skipped, and each command runs with `sh -c`, returning the exit code of the first failure. Output goes to the screen and to `.loctx/reports/gates/<tree>.log` (`<tree>` is `git write-tree` at pre-commit, `HEAD^{tree}` otherwise). Each run appends a header `== <time> stage: <stage> worktree: clean|dirty`, the gates run and skipped with the reason for each, the output, and `exit: <code>`.

**Hooks.** install detects the hook tool and proposes one line per stage, `sh .agents/harness/run-gates.sh <stage>`. For husky it asks in a terminal and puts the line in a `# reins:begin hooks` block (non-interactive only with `--hooks`); for lefthook and pre-commit it shows the line in that tool's format. A stage that already has the line gets no proposal. Without a hook tool it becomes an onboarding to-do. On Windows, `sh` must be on PATH.

**Drift.** A generated file edited by hand. `update` compares it with the hash in `generated.yaml`, shows it and asks (non-interactive: the list and exit 1; `--force` overwrites). Hooks, CI and the audit do not look at drift.

## 7. Generations, migrate, upgrades
The generation signals and the `.ai/` mapping are as in v1.0, and a `migrate` from another harness places the reconcile marker. Every upgrade is idempotent. `update` on 0.1.x or 0.2.0 removes the old skills, hook blocks, reins hook entries and `reins-*` agents (user entries stay), moves the bindings to version 2 and places the reconcile marker.

**0.3.x → 0.4.** When the pin in `install.yaml` is 0.3.x, `update` deletes the removed skills (`roadmap`, `test`, `merge`; a hand-edited one is shown and confirmed first), replaces the settings, flow, records and stops blocks of AGENTS.md with the new blocks, removes `audit.required`, and moves `gates.yaml` to version 2. It adds no `areas`, so the checks behave the same. `.agents/intent/`, `.agents/audit/`, knowledge and `.loctx/` are left alone, so an old spec in progress can be carried on. Clean-up that needs a person is left as `<!-- reins:reset pending -->` with a to-do list: tidying old flow wording left in the project sections, whether to split `ROADMAP.local.md` into intents, whether to split the gates into areas, confirming the profile (`update` writes `profile: full` to an install with `rs-*` agents and `light` to one without, so they keep working as before), and that the old records are reference material — the person is asked whether to remove them from the repository; before that, specs of open branches and pull requests move from `.agents/intent/` to `.agents/spec/` on those branches (or their merge brings the folder back or conflicts), what work in progress still needs goes into `.loctx/intent/` notes, links to the records point at the last commit that has them, and `.agents/audit/` stays with a `.gitkeep`. The reset marker, like the tidy marker, does not block other work: the agent offers the clean-up at the start of the next conversation, and when the person asks for something else it does that and mentions once that the clean-up is pending (onboarding and reconcile still come first). While that marker is pending, the next `update` carries on the same clean-up even when the pin is already 0.4, so an old skill kept because it was edited by hand can still be removed with `--force`. A hand edit is told by comparing with the hashes of the skills 0.3 shipped. When the project already has a section with a block's heading (for example `## Layout`), that block is not placed and the report says so.

## 8. Knowledge
The format of `.agents/knowledge/<date>_<slug>.md` (decision, reason, application, if it changes) is unchanged. In `retro`, or when a person asks, decisions and failures that came up twice or more are proposed as candidates (an update when the entry exists), and written once the person accepts. The search is `grep -l 'decisions:.*<keyword>' .loctx/history/* .agents/knowledge/*`. Since audits are not mandatory, no new `accepted-finding` entries are proposed; existing ones stay. Sorting knowledge by role is left to 0.5.

## 9. CLI and plugin
`npx @bluenyang/reins` — four commands. `install`, `migrate` and `update` take `--dry-run`; all four take `--json`. TypeScript, Node ≥ 22, no Python needed in what ships (R65), and the CLI never calls a model.
- `install [--mode manual|auto] [--hooks]`: layout, tool detection, the profile question (light when non-interactive), gate and area candidates, the hook proposal, the onboarding marker. On top of another harness it points to `migrate`.
- `migrate [--legacy local|committed]`: detects the generation, moves it, places the reconcile marker.
- `update [--yes] [--force]`: rewrites the generated files, confirms hand edits, upgrades (§7). The report shows the CHANGELOG entries newer than the pinned version, by version (`--json` gives `changes` and `changesByVersion`).
- `config`: in a terminal, a screen — `models and roles`, `agent tools`, `mode`, `profile`, `audit` (recommended audit model), `force push with lease (this machine)`, `gates` (view and edit gates and areas, rediscover). The scopes are project (`bindings.yaml`) and local (`.loctx/bindings.local.yaml`). Outside a terminal, flags (`config bindings --set …`, `--fallback …`, `config gates --add …`, `--area …`, `--refresh [--apply <name…|all>]`).
- `config gates --refresh` runs discovery again, shows every gate and candidate with its state (applied and its variants, not applied, already runs) and reason, and leaves the same list, drop candidates first, in `.loctx/gates-refresh.md`. reins never drops a gate by itself; it changes `gates.yaml` only when a person picks or `--apply` names them.
- Generated files may carry a note for people ("to change the settings, run `npx @bluenyang/reins config` in a terminal"), but no sentence tells an agent to run reins. The repository is an npm package and a Claude Code plugin that holds only the install note.

## 10. What changed from v2.0
The brackets name items of spec 025.

- The flow block, "next skill" and the six-section format are gone; what remains are skills the model picks. `roadmap`, `test` and `merge` are gone, `plan` and `gates` are new, and `release`, `audit` and `retro` are started by a person only. (R-1, Q-1)
- The managed blocks are delegation, people, layout and notice. settings, flow, records and stops are gone. (R-2, R-9)
- Instead of quoted approvals (`approvals`, `waivers`, `rev`) and the spec's 진행/수정, five human checkpoints and the plan's `agreed`. The merge cannot be handed to an agent and is blocked by deny rules. (R-3, D-4)
- Review: the first review is mandatory, only Important blocks, and one re-review only when the fix cannot be proven. (R-4)
- Areas and `on` in `gates.yaml` version 2, gates picked by changed files, the `gates` skill. (R-5, D-1, D-2)
- The audit goes from mandatory and twice to optional and risk only. Hand edits to generated files are no longer an audit violation. (R-6, R-7)
- `profile: light | full`. (R-8, D-5)
- Intents in `.loctx/intent/`, specs and plans in `.agents/spec/`. No `W-n`, no `A-n`. (R-10)
- The fast lane. The retro is optional. (R-11, Q-1)
