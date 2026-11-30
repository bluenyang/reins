# Changelog

All notable changes to `@bluenyang/reins` are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). A version is a bundle of intents; `rc.1` means
everything planned for it is done, later `rc.N` are stabilisation only (see
[docs/design.md](docs/design.md) §4).

This file is about the package. The harness that `reins update` re-applies to installed projects
has its own notes in [harness/CHANGELOG.md](harness/CHANGELOG.md).

## [0.4.0] — 2026-12-01

Spec 025: less harness and a place for the human. The flow that forced its order, the quoted approvals and
the mandatory audits are gone; what remains are skills the model picks, five points where a person steps in,
gates by area and an optional audit of risk. Origin: another project where the review → re-implement → gate
loop ran for more than six hours ([design conversation of 2026-11-30](docs/conversation/2026-11-30_0.4-reset.md), Korean).

Stable: 2026-12-01 (the rc.3 commit, unchanged). rc.3: 2026-11-30 (the reset to-do asks whether to remove the 0.3 records, moving open branches' specs and work in progress first). rc.2: 2026-11-30 (the reset and tidy notes no longer block the person's request, and `update` rewrites an earlier rc's note; a person merges every pull request, documents included). Both were found by trying each rc on clones of croffle and allot. rc.1: 2026-11-30 (spec 025).

### Added
- Skills `plan` (one or more plans, each confirmed by a person as `agreed: { at, words }`) and `gates` (the
  gates designed with a person, removals proposed before additions).
- `gates.yaml` version 2: `areas` (name → path globs) and, per gate, `areas` and `on` (stages).
  `run-gates.sh` runs only the gates of the areas a change touches; a gate without areas always runs, and a
  change to `gates.yaml` or the script runs them all. `install` proposes areas (workspace packages, top-level
  directories, documents); `config gates --define-area`, `--area` and `--on` set them without a screen.
- `profile: light | full` in `bindings.yaml`, asked at install (`--profile`) and changed with `config`. light
  keeps the skill bodies; full adds each skill's `references/`, the role files and the `rs-*` agents.
- AGENTS.md blocks `delegation` (now the first block; its first line says a personal
  `.loctx/delegation.local.md` wins), `people` (what a person does) and the rewritten `layout`.
- Deny rules for merging and releasing: `gh pr merge`, `git push` to the default branch (read at install into
  `install.yaml`'s `default_branch`), `npm publish`, `pnpm publish`, `yarn publish`, `yarn npm publish`,
  `bun publish`, `gh release create`, `gh workflow run`, and tag pushes (`--tags`, `--follow-tags`, a
  `refs/tags/` refspec). A work branch push is still allowed.
- `reins update` moves a 0.3 install to 0.4: it deletes the `roadmap`, `test` and `merge` skills (one that
  differs from what 0.3 shipped is kept and listed, with exit 1; a terminal asks, `--force` deletes it),
  replaces the AGENTS.md blocks, removes `audit.required`, writes `profile: full` when there are `rs-*` agents
  and `light` otherwise, changes `gates.yaml` to version 2 without areas (the gates run as before), and leaves
  a `<!-- reins:reset pending -->` note with a to-do list for the `onboard` skill. `.agents/intent/`,
  `.agents/audit/`, knowledge and `.loctx/` are not touched.

### Changed
- Skills are picked by their description; the "next skill" chain is gone. `release`, `audit` and `retro`
  start only when a person asks.
- The first review is required and looks at correctness only; only an Important finding blocks the merge,
  and a fix is reviewed again (its diff, once) only when it cannot be proven mechanically.
- The audit is optional, started by a person, and looks at risk only. The auditor's model stays as the
  recommended one.
- Intents are local notes in `.loctx/intent/`; specs and plans are committed in `.agents/spec/<NNN>_<slug>/`.
- The deployer pushes and opens pull requests only; no setting hands the merge to an agent.

### Removed
- The skills `roadmap`, `test` and `merge`.
- The AGENTS.md blocks `settings`, `flow`, `records` and `stops`.
- `audit.required`, the two mandatory audits, quoted approvals (`approvals`, `waivers`, `rev`), work units
  `W-n` and the adjustment record `A-n`.

## [0.3.4] — 2026-11-25

Stable: 2026-11-25 (the rc.2 commit, unchanged). rc.2: 2026-11-21 (lefthook and pre-commit configs that already run the gate script, found applying rc.1 to real projects). rc.1: 2026-11-20 (intent 024). Gate discovery and refresh fitted to real projects (croffle, allot, pipit-hub), the gate script reading `gates.yaml`, `update`'s changelog under version headings, force push with lease decided per person in `.claude/settings.local.json`, and the skill sentences of the 0.3.3 retro. Origin: the maintainer's reports of 2026-11-17 and 2026-11-18, the 0.3.3 retro (H-1, H-2, H-3, H-5, H-7, H-9, H-10) and the 0.3.2 retro (H2).

### Fixed
- `reins update` lists the harness changelog under a heading per version, newest first, so a "Stable …" line reads as its own version's (before, the entries of several versions ran together). `--json` keeps `changes` and adds `changesByVersion`.
- `reins config gates --refresh` no longer reports healthy gates as gone (a source reins did not write, the old `Makefile#check` notation, a different command) or offers subdirectory gates a root script already runs. It shows every gate and candidate with its state and reasons and never removes a gate by itself.
- `reins install` with husky no longer proposes, or adds with `--hooks`, the gate line a hook file already has outside a reins block; with lefthook or pre-commit it no longer proposes a stage whose configuration already runs the gate script (rc.2, found applying rc.1 to a lefthook project).

### Changed
- Gate discovery: candidates by name pattern and body below the root, workspace packages (pnpm, npm, yarn, bun, turbo, nx, lerna) a root script already runs, Makefile dependencies and recipes, and the one-line `run:` commands of pull-request workflows, each with a state and its reasons. `lint:check` is no bundle check any more; `format:check`, `lint:check` and `type-check` are picked at install; `check:*`, CI and subdirectory candidates are offered, not picked.
- `config gates --refresh`: the rows (`applied`, `applied, written by hand`, `applied, source not found`, `applied, another command`, `not applied`, `not applied, already runs`) replace new/changed/gone/yours, in the report, the screen (add, remove, replace) and `--json` (`rows` instead of `diff`). The same list is written to `.loctx/gates-refresh.md`. `--apply all` only adds; a name removes or replaces, and `remove:<name>` removes a gate, whatever its state.
- `.agents/harness/run-gates.sh` holds no command: it reads `gates.yaml` with POSIX `awk` when it runs, stops with exit 2 on a shape it cannot read or a missing `gates.yaml`, and is written even without a required gate. `config gates` no longer rewrites it; `update` replaces a 0.3.3 script.
- Force push with lease is decided per person (revision 1): the team `.claude/settings.json` no longer denies it; `install`, `update` and `reins config` ask whether to deny it to the agents on this machine and write the answer into `.claude/settings.local.json` (kept in `.loctx/bindings.local.yaml`; denied without a terminal). A deny in any settings file wins over an allow, so a team rule could not be lifted for one person. `--force`, `-f`, a `+` refspec and hook bypass, also after other arguments, stay denied. A machine that never ran reins has no such line.
- Skills: the delegation table first, `git diff --stat` in review requests, call records kept as they came, the twin check after the last change, roadmaps and review records on a spec revision, severity and independent opinions in the first audit.

## [0.3.3] — 2026-11-17

Stable: 2026-11-17 (the rc.1 commit, unchanged). rc.1: 2026-11-17 (intent 023). Gate discovery now sees a root `typecheck` and `lint` script, the second audit's range starts where the first audit's ended, and the `config` models screen follows its scope while a personal group wins only where it speaks. Origin: the maintainer's reports of 2026-11-16 and the 0.3.2 retro (H1).

### Fixed
- Gate discovery (`reins install` and `reins config gates --refresh`) proposes the root `package.json` scripts `typecheck` and `lint` as gate candidates, unless the chosen bundle check (`check`, `verify` and the like) already calls them: by name, or by an identical command. Only a command that runs the script (`pnpm lint`, `npm run typecheck`, `run-s lint typecheck`) counts; a recursive, filtered, other-directory or task-runner call (`pnpm -r`, `--filter`, `--dir`, `turbo`, `nx`, `lerna`), a command with any option, or a mere mention (`echo lint`) does not, so a check may run twice but is never dropped. A script that rewrites files (`--fix`, `--write` and the like) is left out, as for the other gates. Candidates are ordered check, lint, typecheck, test, build, e2e. An existing `gates.yaml` is not changed; `reins config gates --refresh` shows the new candidates and applies only what is picked.
- `reins config`, models and roles: switching the scope changes what the screen shows — project the team's `bindings.yaml`, local what applies to you, with `(local)` on the groups your personal file sets. Before, both showed the merged settings. A personal group now wins only where it speaks: a group model replaces the team's, a role set in `.loctx/bindings.local.yaml` no longer hides the team's model for the group and its other roles, and a fallback alone is added to the team's model instead of switching the group off. An empty group still switches it off. Your `.loctx/delegation.local.md` is rewritten the next time `reins config` or `reins update` runs.

### Changed
- The second audit's range starts at the end SHA of the first audit record's `first.range` (the default branch's SHA when the merge rewrote commits), and the PM copies it into the audit request and `second.range` unchanged. The `audit` skill, the auditor role and the audit template say so; before, the start was "the first audit's head".

## [0.3.2] — 2026-11-15

Stable: 2026-11-15 (the rc.1 commit, unchanged). rc.1: 2026-11-12 (intent 022). The flow between the approvals and the merge, two audits, where a loop ends,
and what the 0.3.1 retro found.

### Added
- `.agents/harness/templates/agents-md-guide.md`: what the project sections of AGENTS.md hold and where
  everything else goes (roadmap, knowledge, `.loctx/`, CONTRIBUTING). The `onboard` skill sorts existing
  content by it and shows the user what goes where. `update` from 0.3.0 or 0.3.1 leaves a
  `reins:tidy pending` note in AGENTS.md once; reins does not touch the project's own text.
- A second audit: after the stable release an audit looks at procedure only and hands its result to the
  retro. `.agents/audit/<version>.md` holds both audits.
- An adjustment record (`A-n`) in the spec template, for changes smaller than a work unit made while working.
- Knowledge entries of `kind: accepted-finding`: an audit finding accepted three times or more is proposed
  by the retro, and the audits then list it as a known acceptance instead of a violation.

### Changed
- After the spec is accepted, implementation, review, test, push, PR, CI and the first audit are one flow
  without asking. "Anything that leaves the machine" is no longer a stop for a branch of the work in
  progress; every merge and a stable release still wait for the user's instruction.
- The audit that ran after the merge now runs before it, on the PR branch, and looks for risk; its record
  is committed on that branch. Fixing records or documents does not call for another audit.
- Only a work unit added, dropped or rescoped stops for approval; another order of the units, another
  method inside a unit and a small fix from a review, an audit or an rc check go on and are recorded.
- The retro ends a loop: the PM reports and stops, and the next intent is written when the user starts the
  next work. While a release approval or a merge or stable instruction is awaited, no other unit's work is
  started. Naming a version is not an instruction to start it.
- The PM is the model in the conversation. No setting names its model: the delegation block says
  "you are the PM — the model in this conversation", and without an auditor model the audit is a fresh run
  of that model. `default` in `bindings.yaml` is no longer read; files that hold it keep loading, `config`
  drops the key when it writes the file, and `config bindings --set default=…` is refused.
- The `merge` skill: the PM judges which PR a merge instruction means and asks when it cannot tell, deletes
  the merged branch, and keeps a table of branch and default-branch SHAs when the merge rewrote commits.
  The `review` skill: every work unit is reviewed, or the spec records that it was not and why. The `retro`
  skill lists apart the proposals that are about the harness itself.

### Fixed
- The report of `update`, `install` and `config` marks a generated file it rewrote as changed (`~`); only a
  path that did not exist before the run is new (`+`).

## [0.3.1] — 2026-11-11

Stable: 2026-11-11 (the rc.2 commit, unchanged). rc.1: 2026-11-11 (intent 021). Follow-ups from the 0.3 retro and from the reviews and the audit of this version. rc.2 (2026-11-11): `update` prints what a hooks block held when it rewrites it, the hook line to add where it adds none, and a generated file it left alone — the report of rc.1 did not show them (found while checking the published rc.1).

### Added
- `.agents/harness/run-gates.sh`: one script, written from `gates.yaml`, that runs the project's required
  checks and keeps their output per tree in `.loctx/reports/gates/<tree>.log` (stage, work tree clean or
  dirty, exit code). Hooks call it with one line per stage; `update` rewrites the hooks block 0.3.0 wrote
  and shows what it held. Before an audit the PM fills in the logs missing for a commit.
- Fallback models: `fallback` on a group or a role in `bindings.yaml` and the personal file,
  `config bindings --fallback <group>[.<role>]=<model|none>` and a `fallback (optional)` entry on the
  group screen. `config` writes the fallback's call line into the delegation table; reins resolves nothing
  while a project works.
- `config gates --refresh [--apply <name…|all>]` and a `gates` item on the config screen: the discovery of
  installation runs again, the differences from `gates.yaml` (new, changed, gone) are shown, and only what
  is picked is applied.
- The `retro` skill proposes knowledge candidates from decisions and failures repeated in history and the
  audit.
- Known models: `claude-fable-5-2`, `gpt-6-sol`, `gpt-6-luna`.

### Changed
- `.claude/settings.json` is merged, not replaced: reins changes only the deny rules it wrote (listed under
  `owned:` in `generated.yaml`) and keeps every entry of the user's, also with `--force` and in a file it
  never wrote.
- The auditor is read-only: its call line no longer asks for write access; it returns the audit record and
  the PM writes it unchanged.
- `update` heads the `.agents/AGENTS.previous.md` it makes from an install of 0.2.0 or earlier with a
  warning not to run the reins commands named in it.
- A `bindings.yaml` that holds a `fallback` is refused by the `config` of 0.3.0: everyone on a team moves
  to 0.3.1 together.

### Fixed
- A call line in the delegation table uses the vendor's default command (`codex`, `agy`, `cursor-agent`)
  when the settings record no CLI for it, instead of the vendor's name.
- `config gates --add` on a `gates.yaml` without `order` no longer writes an order that holds the new gate
  alone.

## [0.3.0] — 2026-11-10

Stable: 2026-11-10 (the rc.4 commit, unchanged). rc.1: 2026-11-09. rc.4 (2026-11-10): outside a git repository, without git, or when git cannot read the repository, every command prints one line and exits 2 instead of a stack trace (only the first is told to run git init). rc.3 (2026-11-10): a personal delegation table `.loctx/delegation.local.md` when local settings delegate differently from the team, pointed to by every skill and the delegation block; commits at meaningful units (revertible without taking other work along) in the flow, the skills and the audit; the audit reads PR and CI records the PM collects (intent 020). rc.2 (2026-11-09): single mode shows kept assignments as used in multi only; a known-model list per vendor; the scope global is now project (only project and local); a mode switch adds a light mode-changed note instead of a reconcile. reins manages the harness only (intent 019). 0.2.1–0.2.8 were cancelled. Audit: [.agents/audit/0.3.0.md](https://github.com/bluenyang/reins/blob/c1609ae97a6e8cb257738c87476cd191c3a3a1f2/.agents/audit/0.3.0.md).

### Removed
- The commands used during work: `check`, `gate`, `new`, `status`, `metrics`, `retro`, `knowledge`,
  `recall`, `doctor`. Nothing reins installs runs reins while a project works.
- The harness/loop/graph tiers, plan.md, ticket files, the bus, metrics.jsonl, the stop grades and ids,
  the enforcement table.

### Changed
- Four commands: `install`, `migrate`, `update`, `config` (`configure` is an alias).
- Single agent by default; seven role groups switched on by assigning models (`bindings.yaml` version 2).
- Eleven stage skills (`onboard` … `retro`) without a conductor; AGENTS.md blocks state the flow, the
  delegation table, approvals and when to stop.
- Hooks are the project's gate commands in the project's hook tool; the audit after every merge judges
  whether the flow was followed.
- `update` moves 0.1.x and 0.2.0 installs: bindings 1 → 2, old skills, agent files, hook blocks and runtime
  hook entries out (the user's stay), AGENTS.md reconciled by the PM.

## [0.2.0] — 2026-10-29

`reins config` settings screens, roles on and off, install and update questions as screens.

- `reins config`: a settings screen on a terminal (prompter layer on `@clack/prompts`, loaded only when a screen is drawn); without a terminal it prints the resolved bindings table (`--json` for JSON).
- `reins config` models and roles screens: switch the write scope (`local` or `global`), roles on or off, and pick a role's vendor (detected ones) and model (`agy`/`cursor-agent` model lists, known lists for claude and openai, or `other`); each choice is written at once through `configure bindings`.
- Roles can be switched off: `roles.<r>.enabled` in `bindings.yaml` (team) or `.loctx/bindings.local.yaml` (you, wins both ways), `reins configure bindings --disable|--enable <role…> [--local]`, role files gain `covered_by`; pm, implementer and verify-tool stay on, a team-off role gets no agent file, `reins status` shows `off → <role>` and `on (local)`, T1 warns for a ticket whose role is off.
- `reins install --mode manual` on a terminal asks vendors, language, gates and subdirectory gates as screens (piped answers unchanged); `reins update` on a terminal shows the plan and asks before writing, `--yes` skips the question.

## [0.1.5] — 2026-10-27

Enforced versus advised, per-user binding overrides, documents with every rc, CI on more platforms.

- `harness/policy/enforcement.yaml` says how each rule is held (blocked, checked or advised), and the README and design tables are rendered from it (`pnpm docs:enforcement`) (intent 013).
- Node ≥ 22 (commander 14), `.gitattributes` with LF endings, and CI on Ubuntu, Windows and macOS with Node 22 and 24 (intent 013).
- Bindings in two layers: the committed `bindings.yaml` no longer records `detected`; `.loctx/bindings.local.yaml` holds detection and your own `configure bindings --local --set` overrides, `reins status` and `--show` print the resolved model per role, and roles on another vendor also get a Claude fallback agent file (intent 013).
- `install.yaml` `release.docs` lists the documents a release must update (roadmap row, CHANGELOG section, README status line); T5 warns for each one that still describes the previous state, and deploy updates them on the release branch before T5 (intent 013).
- `reins check --stage rc-close --release <V> --stable` prints the stable dispatch lines (user's instruction only) and warns when no rc is recorded; without it T5 only hints at `--stable` (intent 013).

### rc.2
- Every command, not only `check`, ends quietly when its output is cut (`reins update | head`); before, it crashed with EPIPE.
- `reins update` moves `vendors.<v>.detected` (and its timestamp) from a 0.1.4-style `bindings.yaml` into `.loctx/bindings.local.yaml`, keeping comments and every other key; a vendor the local file already has is kept (intent 013).

## [0.1.4] — 2026-10-27

Readiness for large repositories (intent 012).

- `install.yaml` `release:` sets the release workflows; T5 prints their `gh workflow run` lines and deploy dispatches them (merge target is the default branch); `update` keeps `release:` and unknown keys.
- Gate discovery also finds subdirectory candidates (`package.json` scripts, `Makefile` targets, `go.mod`; depth 3). `install` offers them in manual mode and reports them in auto mode; `reins configure gates [--add <name>…]` lists and appends them.
- `migrate` numbers open work `000-1…000-N` in path order (no more repeated `000-1`), remaps `depends` inside a version and records the rest in `asks:`, writes intent 000 as a draft, and takes `--legacy committed` (secret-pattern files stay in `.loctx/_legacy/`).
- `install` and `migrate` no longer touch `.claude/memory/*`; each file gets a draft `.loctx/knowledge-proposals/memory-<name>.md` to accept with `reins knowledge accept`. `*.env` joins the C4 secret patterns (`*.example*` and `*.sample` stay allowed).
- `update` deletes harness files the tier no longer installs (e.g. `.agents/harness/CHANGELOG.md` from a 0.1.0 install) and lists them; `--dry-run` only lists. Drift compares only the files the tier installs and warns about such leftovers instead of stopping with F2.
- `status` names the CLI version next to the harness version (`cli <pinned> (running <package>)`, JSON `cliInstalled`/`cliPackage`) and its next action for an intent with open tickets follows the first ticket (`implementer: <id>`, `reins-review: close <id>`, `pl: unblock <id>`); `update` opens with `cli vA → vB, harness vX → vY` and says `already up to date` when nothing changed.

### rc.2
- `publish.yml` pushes the release commit and tag with the `PUBLISH_DEPLOY_KEY` deploy key when the secret is set, so the default branch can require PRs with deploy keys as the only bypass.
- `reins migrate --dry-run` also lists the subdirectory gate proposals and `.claude/memory` drafts the install step would produce (it used to skip that step).
- `install` and `migrate` propose a `release:` draft (printed in the notes, never written) from `.github/workflows` files that have a `workflow_dispatch` trigger, when `install.yaml` has no `release:` key.

## [0.1.3] — 2026-10-27

The workflow the maintainer laid out, end to end (intents 008–011). Harness 0.1.2.

### Added
- Stage skills: reins-roadmap, reins-intent, reins-spec, reins-implement, reins-review (ticket and ticketless modes), reins-test, reins-release, reins-retro; reins-loop conducts them. Each runs its stage check first and pins the CLI to the installed version.
- Release flow: master only through PR → CI → rebase merge (T4 holds direct pushes, A4); when a version's plan is done and T5 passes, the deploy role stages `<V>-rc.N` automatically; stable only on the maintainer's instruction and only from the last rc tag commit.
- `reins new intent|ticket|request` scaffolds schema-valid files; `reins gate --respond` runs every declared gate and writes the bus response (verification in one call).
- `reins retro` counts repeated reasons and decisions; `reins knowledge propose|accept` promotes lessons only after the user approves; an unapproved knowledge entry stops the verifier. First five lessons promoted.
- Public roadmap `docs/ROADMAP.md` (+ .ko); a stage-skills line in every role.
- Repository workflows: labeler, trufflehog, CODEOWNERS, issue forms, a PR template; staged npm publishing.

### Changed
- Intent status `released`; 001–007 marked released; status shows no next action for them.
- sync-version changes only the version string; the publish summary no longer calls `npm stage list`.

### Fixed (rc.2)
- `reins new ticket` takes the ids the plan reserved before numbering past them.
- `reins knowledge dismiss <key> --reason` records a candidate that is not a lesson; retro and status stop counting it until it repeats further.
- Tests remove every temp dir they create (a run had left about 10,000 under /tmp).
- The flaky e2e control test: one test file rebuilt `cli/dist` while others ran the CLI.

### Fixed (rc.3)
- Stage skills ran the CLI at the harness version (0.1.2, which lacks `new`, `retro`, `knowledge` and `gate --respond`). `install.yaml` now records `cli:`, the package version that wrote the install, and the skills read it.

## [0.1.2] — 2026-10-26

A Claude Code plugin (intent 007).

### Added
- The repository is a Claude Code plugin and marketplace: `/plugin marketplace add bluenyang/reins`, `/plugin install reins@bluenyang`, then `/reins:reins-setup`.
- `sync-version` keeps `.claude-plugin/plugin.json` and the `reins-setup` SKILL.md pin equal to the package version (run by the `version` script).
- CI runs `claude plugin validate .`.

### Changed
- The publish workflow builds first, sets the version through `npm version`, runs `reins update`, asserts every version pin, and commits the version files and updated installs together with the tag.

## [0.1.1] — 2026-10-26

Stabilisation: the known issues of 0.1.0 that the loop found (intents 004–006). Harness 0.1.1.

### Fixed
- pre-commit checks what is staged (the index), including schemas, paired installed files and generator inputs — not the working tree.
- T3 validates the last bus exchange against its schemas, reports unparsable bus files as F2, reads absolute evidence paths inside the repository (outside: D5), and warns (D4) on empty gate output.
- Hand-edited or deleted AGENTS.md managed blocks are F2 (`reins:override` and a project section of the same heading are respected); pushing a tag deletion is A1 HOLD.
- `check` no longer crashes in a repository without commits; output cut by `| head` exits quietly with the verdict code.
- One vendor inference for install and configure (`cursor-` models included); model ids checked against `agy models` and `cursor-agent models` (listing only, never blocking).
- qa-design and qa-run default to model ids agy offers; generated settings deny `git commit -n`.
- Tests never read the developer's `.loctx/` or spawn a real vendor CLI.

### Changed
- Premise stop conditions C1/C2 are now P1/P2 (red lines C1–C10 unchanged); old metrics records still read.
- Code review sees only the change: the review request carries each change's intent, requirement and evidence; `skills/reins-loop/references/vendor-cli.md` has the vendor CLI recipes.
- Violation scenarios: 25/25 stopped.

### Known issues
- `.env.*` read denial stays a fixed list (Claude Code permission globs have no negation); an exact check via a hook comes in 0.2.


## [0.1.0] — 2026-10-26

Round one: the graph design, self-install and self-migrate of this repository, and the verifier.
Published to npm while the rc was still under verification; fixes go to 0.1.1.

### Added
- `reins check`, the harness verifier. Stages `ticket-start` (T1), `pre-commit` (T2), `verdict` (T3),
  `pre-push` (T4) and `rc-close` (T5), and `--drift` in three layers (format, convention, match).
  Verdicts CONTINUE, HOLD, STOP and ESCALATE as exit codes 0, 10, 20 and 30; every stop names a
  reason id from A1 to G2 and how to resume.
- Harness sources in `harness/`: twelve roles with their `must_not` lists, red lines C1–C10,
  24 stop conditions, budget scopes and transition points, JSON Schemas for intent, spec, plan,
  ticket, knowledge and bus files, templates, and Node knowledge seeds.
- `reins install harness|loop|graph` with `--mode manual|auto`, `--hooks` and `--dry-run`. It refuses
  over a 3rd or 4th generation harness and points to `migrate`.
- `reins migrate` — moves an existing `.ai/` workspace onto the layout, converts open work into
  tickets and swaps the AGENTS.md sections reins owns for managed blocks, keeping the originals.
- Generator for Claude Code: `.claude/agents/reins-<role>.md` per Claude-bound role,
  `.claude/settings.json` deny rules derived from the red lines, and `.claude/skills/` copies.
  Generated files are tracked in a manifest; a hand edit is caught as C3.
- `reins update` — re-applies the packaged harness, keeps project-owned bindings, gates and sections.
- `reins configure bindings` — `--set role=model` or `--vendors`, then regenerates vendor files.
- `reins gate` — runs `gates.yaml` exactly as declared and keeps the raw output (`$ cmd` … `exit N`)
  in `.loctx/reports/` as the evidence T3 reads.
- `reins status` — read-only view of the harness, intents with their next action, open tickets with
  their next check, bus files and the last history entry. Built through this repository's own loop
  as intent 001.
- `reins metrics` — every `check` and `gate` run appends a `reins/metric@1` line to
  `.loctx/reports/metrics.jsonl`; `reins metrics record` adds the tokens of a role run; the summary
  gives tokens by role, vendor, ticket and intent and knowledge stops per ticket (intent 002).
- Violation scenarios: `test/e2e/violations.test.ts` runs eighteen deliberate violations against the
  built CLI (`violations: 18/18 stopped`), and [docs/violations.md](docs/violations.md) lists who
  catches each red line and stop condition, gaps included (intent 003).
- Skills `reins-setup`, `reins-intent` and `reins-loop`, installed to `.agents/skills/` and indexed in
  `.agents/SKILLS.md`.
- GitHub Actions CI: `pnpm check`, build, `reins check --drift`.
- README in English and Korean, LICENSE (MIT), CONTRIBUTING.

### Known issues
- Of the 34 red lines and stop conditions, 12 have no detection yet and 6 only partial; see
  [docs/violations.md](docs/violations.md) (Gaps).
- `check` fails in a repository without any commit.
- Hand edits inside AGENTS.md managed blocks are not reported as drift yet.
- Generated files exist for Claude Code only; Codex, Gemini and Cursor arrive in 0.2.
- `recall`, `doctor` and `configure budget|gates|language` are not implemented.

[Unreleased]: https://github.com/bluenyang/reins/commits/master
[0.1.2]: https://www.npmjs.com/package/@bluenyang/reins/v/0.1.2
[0.1.1]: https://www.npmjs.com/package/@bluenyang/reins/v/0.1.1
[0.1.0]: https://www.npmjs.com/package/@bluenyang/reins/v/0.1.0
