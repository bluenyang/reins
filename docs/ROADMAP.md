# Roadmap

Korean edition: [ROADMAP.ko.md](ROADMAP.ko.md). Where the two disagree, the Korean file wins.

A version is a bundle of intents. rc.1 means everything planned for the version is done; later rcs only stabilise. An rc is checked by a person, and a stable release is cut only on the maintainer's explicit instruction.

## 0.1 — graph design, self-install and self-migrate

The first target is this repository itself.

| Version | State | Content |
|---|---|---|
| 0.1.0 | published | the verifier (`reins check`), the harness sources (twelve roles, stop conditions, schemas, templates), self-install and `migrate`, generated agent files and `update`, the loop checks and `reins gate`, three entry skills, `reins status`, metrics, the violation scenarios, README in two languages |
| 0.1.1 | done | stabilisation: fixes the loop found in 0.1.0 (drift detection of managed blocks, evidence paths, sealed tests, model id checks, stop id collisions, bus response schema) |
| 0.1.2 | done | Claude Code plugin: `/plugin marketplace add bluenyang/reins`; the plugin carries `reins-setup` only, the other skills are installed into the project |
| 0.1.3 | published | stage skills, release flow, retro and knowledge, loop fixes (below) |
| 0.1.4 | published | readiness for large repositories: release flow as a repository setting, gate discovery in monorepos and Go, migrate ticket ids, carrying memory files on install, `*.env` secrets |
| 0.1.5 | published | enforced versus advised, documents updated with every rc, CI on more platforms (below) |

### 0.1.3

- **Stage skills.** The loop is split into ten skills, one per workflow stage; `reins-loop` stays as the conductor that calls them in order.
- **Release flow.** The publish summary and version sync are corrected, and the deploy role's rc flow is written down as a skill.
- **Retro and knowledge.** Recurring reasons are counted and promoted to knowledge through proposal, approval and commit; `reins recall` is the lookup.
- **Loop fixes.** Tickets and bus requests are created by `reins new` instead of by hand, `--respond` writes the verify response, and `status` no longer asks to close an already released intent.

### 0.1.5

- **Enforced versus advised.** The README promises control, but role permissions, the scope of a change and budgets still rely on the agent's cooperation. Every rule gets one line that says how it is held: blocked by a script or hook, checked at a transition, or written in a role or skill only. The table goes into the README (both editions) and the design document, and the rules that are only advised become the input for 0.2. Model bindings get two layers: the committed `bindings.yaml` is the team default, and a git-ignored `.loctx/bindings.local.yaml` holds each user's overrides and detected vendors; the CLI resolves the model a role actually runs on, instead of the skill text asking the agent to fall back.
- **Documents with every rc.** An rc ends up on the default branch, so its documents should be current there too: the roadmap state, the CHANGELOG section and the README status line move in the same release PR as the code, and T5 warns when they still describe the previous state.
- **CI on more platforms.** The package declares Node 20 or later, but CI runs only Ubuntu with Node 24. CI runs `pnpm check` on Node 20, 22 and 24 and on Windows and macOS as well, and what fails there is fixed in the same version.

## 0.2 — closed at 0.2.0

| Version | State | Content |
|---|---|---|
| 0.2.0 | published | `reins config` TUI (models and roles, local or team scope, roles on and off), install and update as screens |
| 0.2.1–0.2.8 | cancelled | replaced by 0.3 (maintainer, 2026-11-07) |

The 0.2 plan answered "agents do not follow the harness" by putting reins into the work. Since 0.1.0 skills and git hooks ran `npx @bluenyang/reins`, and the unreleased branch `feat/loop-enforcement` added runtime hooks on every prompt and tool call and units of work, approvals and audits owned by the CLI. An applied repository then depends on the reins package while it works: offline without a cache it stops, and a compromised package reaches every applied repository. Volatile files were only partly deleted and had no lifetime. `feat/loop-enforcement` (intents 015–018) is not merged.

## 0.3 — reins manages the harness, nothing more

State: **0.3.0 published** (2026-11-10, stable from the rc.4 commit). rc.3 carried intent 020 (a personal delegation table, commits at meaningful units, PR and CI records for the audit). rc.4 is stabilisation 019 ST-8: a clear message instead of a stack trace when reins runs outside a git repository, found while checking rc.3 (added here after the fact, as the rc.4 audit asked).

- **reins has four commands: `install`, `migrate`, `update`, `config`.** No hook, skill or agent calls reins while the project works; the installed harness works without reins and without a network. The commands used during work (`check`, `gate`, `new`, `status` and others) are removed.
- **Checks belong to the project.** Stage checks run in hook tools such as lefthook or husky, or in scripts inside the project; reins proposes or sets them up at installation.
- **A single agent is the default.** Multi-agent work is switched on by assigning models to role groups (PM, PL, Planner, Implementer, Executor, Advisor, Auditor); a group without a model is done by the PM. In single mode the PM may still use subagents of the same model for read-heavy work (research, review, audit) and urgent parallel work. Basis: Anthropic, [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (2026-10-22).
- **Flow and stage skills.** `ROADMAP.local.md` → `ROADMAP.md` → intent (direction and plan) → spec → implementation → test → merge → audit → release → retro → cleanup. The skills are `onboard`, `roadmap`, `intent`, `spec`, `implement`, `review`, `test`, `merge`, `audit`, `release`, `retro`; single and multi mode use the same skills, and AGENTS.md holds the order.
- **An audit for every version.** After the merge and before the rc, an audit checks that the stages were followed and commits its result to `.agents/audit/`. It is mandatory unless the user switches it off. Approvals are recorded by the PM, quoting the user.
- **Onboarding.** After installation, the PM's first conversation reads the project, asks the user, and writes the project sections of AGENTS.md (goals, commands, rules, red lines, document language).
- **Every file has a lifetime when it is created.** Working records are deleted after the retro; history keeps one page per version.
- **Existing installs move with `update`.** reins calls in skills and hooks are removed, and accumulated `.loctx` files are deleted after the user confirms.

### 0.3.1 — published

State: **0.3.1 published** (2026-11-11, stable from the rc.2 commit; intent 021). rc.2 is a stabilisation found while checking the published rc.1: `update` prints what a hooks block held when it rewrites it, and the settings file it could not merge and the hook proposals. Follow-ups from the 0.3 retro (maintainer, 2026-11-10).

- **The retro proposes knowledge candidates.** The `retro` skill finds decisions and failures repeated in history and the audit and proposes them as knowledge candidates. Design §8 said so, but the skill did not: 0.2.0 passed without a retro and nothing was promoted during 0.3.
- **`.claude/settings.json` is merged.** `update` no longer compares the file as a whole; it keeps the user's entries (allow and others) and changes only reins' own. Today one added permission makes `update` skip the file as edited by hand, and `--force` drops the user's permissions.
- **The auditor is read-only.** The auditor's call line becomes read-only, and the PM writes the audit record.
- **Check output is kept for every commit.** The output of the project checks a hook runs is kept, so the audit can confirm that each commit passed. One script inside the project runs the checks and keeps the output, and any hook tool calls it with one line. A commit without a log (one rewritten by a rebase, for example) is filled in before the audit: the PM runs the checks at that commit. Hooks run the project's checks only and never call reins.
- **The command in a call line.** When the settings record no CLI for a vendor, the delegation table uses that vendor's default command (`codex exec …`) instead of the vendor's name (`openai exec …`) (found in the 0.3.1 review).
- **A test fix.** The end-to-end test no longer fails because a globally installed reins sits next to node (found while preparing 0.3.1). A follow-up from the review made after the audit: it does not fail either when a global reins sits in a system path (`/usr/bin`).
- **Two sentences of the English design.** The comparison of the two editions made after the audit found them saying something else than the Korean edition; they are brought in line.
- **Checks found again.** `config gates --refresh` runs the discovery of installation again, shows how it differs from `gates.yaml` (checks newly found, checks whose command changed, checks whose source is gone) and applies only what the user picks. The `config` screen shows the check settings and offers the same refresh.
- **Fallback models.** A role may name a fallback model. `config` writes the fallback's call line next to the role in the delegation table, and the PM follows it when the first call cannot be made. reins resolves nothing while the project works.
- **Known models refreshed.** The model list `config` offers follows the current models. `claude-fable-5-2` can be chosen, but is not on the list of models seen working in this environment (decided after the audit).
- **A warning at the head of `AGENTS.previous.md`.** The copy made when `update` moves an install of 0.2.0 or earlier starts by saying that it is a copy of instructions from 0.2.0 or earlier and that the reins commands it names do not exist in 0.3 and must not be run.

### 0.3.2 — published

State: **0.3.2 published** (2026-11-15, stable from the rc.1 commit; intent 022).

Fills the gaps in the flow that building 0.3.1 showed (maintainer, 2026-11-11; background in the [design conversation](conversation/2026-11-11_flow-audit-agents-md.md), in Korean).

- **One flow after the approvals.** Once the intent and the spec are approved, implementation, review, test, PR and CI follow without asking. A merge and a stable release still wait for an instruction.
- **Adjusting the spec while working.** Adding or dropping a work unit, or changing its scope, stops for approval. A change of method inside a unit, and a small fix that comes out of a review or an audit, goes on and is reported afterwards.
- **Two audits.** When CI passes, a first audit looks at risk before the merge; after the merge and the release a second audit looks at procedure only, and its result goes to the retro. Fixing records or documents does not call for another audit.
- **Accepted findings.** An audit finding that keeps repeating and is accepted every time is written into knowledge, and the audit marks it as a known acceptance instead of a violation.
- **A guide for AGENTS.md, and onboarding.** AGENTS.md holds the project's goal, its structure, the common rules and the instructions that matter. In the first conversation after an installation or a migration the existing content is sorted: progress goes to the roadmap, decisions to knowledge, personal notes to `.loctx`.
- **Where a loop ends.** A loop is the unit of work the user asked for (usually a version) and its retro. The retro ends it: the PM reports and stops, and the next intent is written when the user starts it, unless the user named another end ("go on to 0.4", "do not stop"). Where the loop waits for the user (a release approval, a merge or stable instruction) the PM reports and waits, and does not fill the time with the next unit. Naming a version is not an instruction to start it; ideas for later are written to the roadmap whenever they come (0.3.1 retro: the first draft of this version's intent was written right after 0.3.1-rc.1).
- **The PM is the model in the conversation.** The harness no longer names a PM model. The delegation block says "you are the PM", roles without a model and the audit are done by that same model, and `config` assigns models only to the roles that need another one.
- **Harness problems met here are fixed in the harness.** What concerns function and the control of agents moves from this repository's own conventions into the skills: the PM judges which PR a merge instruction means (what it proposed, or the PR just mentioned) and asks when it cannot tell; a merged branch is deleted at the merge; records name the default branch's SHAs when a merge rewrites them. What differs by project (document languages, commit message format) stays out.
- **Two small fixes from the 0.3.1 retro.** The `review` skill has a unit that changed tests only reviewed, or recorded as not reviewed. The `update` report no longer marks an existing generated file it rewrote as a new file.

### 0.3.3 — published

State: **0.3.3 published** (2026-11-17, stable from the rc.1 commit; intent 023). Origin: the maintainer's report of 2026-11-16 and the 0.3.2 retro (H1).

- **Gate discovery sees the root `typecheck` and `lint`.** Install and `config gates --refresh` propose them as gate candidates unless the chosen bundle check already calls them; recursive, filtered, other-directory and task-runner calls, a command with any option, and a mere mention do not count. Already installed repositories run `reins config gates --refresh` once to see the new candidates (`update` leaves `gates.yaml` alone).
- **The second audit's range.** It starts at the end of the first audit record's `first.range` (the default branch's SHA when the merge rewrote commits), not at "the first audit's head" (0.3.2 retro, H1).
- **`config` and personal settings.** Switching the scope on the models screen changes what it shows (the team file, or what applies to you, marked `(local)`), and a personal group wins only where it speaks instead of hiding the team's whole group (the maintainer, 2026-11-16).
- Left for the next version: how a branch is updated after a rebase, which the harness forbids by force push today (0.3.2 retro, H2).

### 0.3.4 — published

State: **0.3.4 published** (2026-11-25, stable from the rc.2 commit; rc.1 2026-11-20, intent 024). rc.2 stops proposing the gate line to a lefthook or pre-commit config that already runs it (found applying rc.1 to real projects). Origin: the maintainer's reports of 2026-11-17 and 2026-11-18, the 0.3.3 retro and the 0.3.2 retro (H2).

- **Gate discovery and refresh fit real projects.** Candidates by name and body, workspaces and pull-request CI, each with a state and its reasons; refresh shows every gate and candidate as applied or not, never "gone", and leaves the list in `.loctx/gates-refresh.md` so a person picks and an agent edits `gates.yaml`.
- **The gate script reads `gates.yaml`.** Editing `gates.yaml` is enough; a shape the script cannot read, or no `gates.yaml`, stops the run.
- **`update` lists the changelog under version headings.**
- **husky** is not proposed a gate line it already has.
- **Force push with lease, per person** (0.3.2 retro H2, first audit): the team settings no longer deny it; install, update and `config` ask each person and write the answer into `.claude/settings.local.json`. The merge skill keeps the default branch and tags out.
- **Skill sentences from the 0.3.3 retro** (H-1, H-2, H-3, H-5, H-7, H-10). H-4 and H-6 wait for 0.4, which reshapes the audit's inputs.

## 0.4 — less harness, a place for the human

State: **0.4.0 published** (2026-12-01, stable from the rc.3 commit; spec 025). rc.2 and rc.3 are stabilisation found by trying each rc on clones of real projects: the reset and tidy notes no longer block the person's request, a person merges every pull request (documents included), and the reset to-do asks whether to remove the 0.3 records, moving open branches' specs first. The plan of 2026-11-19 (agent hooks, forced re-review of every fix) is dropped. The trigger was another project, where the review → re-implement → gate loop ran for more than six hours and used a large share of the token budget. Why: [the design conversation of 2026-11-30](conversation/2026-11-30_0.4-reset.md) (Korean).

- **Skills, not a flow.** No enforced order of steps; the model picks the skill that fits (`intent`, `spec`, `plan`, `implement`, `review`, `gates`). Release documents, the audit and the retro are skills only a person starts.
- **Human checkpoints.** A person states the requirements, confirms the plan, checks the completion report, merges, and releases (rc included). In between the agent goes on without asking. Merge and release commands are denied to the agents.
- **What intent, spec and plan are for.** An intent is a local note that organises an idea; many pile up and are dropped. A spec holds the requirements and the basic design, is committed, and starts with the why and the rejected alternatives. A plan holds the files, order, risks, verification and what the person should watch; it is not binding, and what changed is gathered in the completion report. A small fix needs neither spec nor plan.
- **A review criterion.** The first review is required. Only an Important finding about correctness blocks the merge. A fix is reviewed again, its diff only and once, only when its resolution cannot be shown mechanically.
- **Gates by area.** `gates.yaml` is split into areas, and only the gates of the areas a change touches run. A person designs the gates with the agent, which proposes removals and clean-ups before additions.
- **The audit looks at risk only, and is optional.** The two mandatory audits and the procedure verdicts go.
- **A person's commit is not contamination.** When its intent is clear it is accepted; when not, the agent asks first.
- **AGENTS.md as a table of contents.** The delegation table becomes the fixed first block; what people do and the layout are the only other blocks.
- **light and full.** Chosen at installation, changed with `config`; full adds detailed procedures and roles for small models.
- **Moving with `update`.** What 0.4 no longer has is removed from 0.3 installs; clean-up that needs a person is left as an AGENTS.md marker for `onboard`.
- Moved to 0.5: knowledge by role.

### 0.4.1 — folders that are not git repositories, gates from agent hooks

State: **planned** (maintainer, 2026-11-30).

- **Installing into a folder that is not a git repository.** Without a git root, the folder reins runs in is the root. For a hub that holds several repositories, the harness and the skills sit once at the hub's root, and each repository is an area.
- **Gates run from agent hooks too.** The hook tool is a choice that follows the stack. An agent tool's hook calls `run-gates.sh` when the work ends or right before an action that is hard to undo, such as a push, and only the gates of the repositories that changed run. Not at every edit or commit, which can be undone. The first setup (`onboard`) settles the areas and gates of each repository with the person and adds the hook. Claude Code first; other tools as their hooks are confirmed.

## 0.5 — rollout

- Application to Team Croffle repositories, repository by repository with the owner's permission.
- Migration of the remaining `.ai/` harnesses.
- Knowledge by role: each entry names the roles and stages that read it, with rules for tidying what piles up (moved from 0.4).

## 1.0 — not scheduled

reins stays on 0.x and gains features until the maintainer considers the system settled; stabilising alone does not make it 1.0. Until then the file formats (schema `@1`) may change in a minor version, and `update` or `migrate` moves existing installs.
