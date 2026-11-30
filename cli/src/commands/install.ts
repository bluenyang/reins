import { existsSync, readFileSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse, stringify } from 'yaml';
import type { Asker } from '../lib/ask.js';
import { askerPrompter, BACK, EXIT, type Prompter } from '../lib/prompter.js';
import { draftRelease, releaseDraftNotes } from '../lib/release.js';
import { applyBlocks } from '../lib/blocks.js';
import {
  discoverGates,
  generation,
  stacks,
  vendors,
  type Areas,
  type Generation,
  type Vendor,
} from '../lib/detect.js';
import { apply, listFiles, type Applied, type Write } from '../lib/fsx.js';
import { defaultBranch, repoRoot } from '../lib/git.js';
import { harnessVersion, packageHarness, packageSkills, packageVersion } from '../lib/upstream.js';
import { generateVendorFiles } from '../lib/generate.js';
import { GATE_SCRIPT, hookLine, requiredGates } from '../lib/gate-script.js';
import { defaultBindings, readTeam, type BindingsV2 } from '../lib/bindings.js';
import { overlayReader, workTreeReader } from '../lib/reader.js';
import {
  LOCAL_DELEGATION,
  ONBOARDING_PENDING,
  RECONCILE_PENDING,
  onboardingNote,
  placeNote,
  refreshNote,
  renderBlocks,
  tidyNote,
} from '../lib/agents-md.js';
import { syncLocalDelegation } from '../lib/local-delegation.js';
import { readManifest, writeGenerated, type GenWriteResult } from '../lib/vendor-write.js';
import {
  applyLocalForcePush,
  FORCE_WITH_LEASE_QUESTION,
  recordedForceWithLease,
  type ForceWithLease,
} from '../lib/local-settings.js';
import {
  harnessInProfile,
  outOfProfile,
  PLUGIN_ONLY,
  profileOf,
  removeFiles,
  skillFileInProfile,
  type Profile,
} from '../lib/profile.js';

export interface InstallOptions {
  mode: 'manual' | 'auto';
  /**
   * The profile of a new bindings file (design §2, §9): given by `--profile`, else asked on a terminal, else
   * light. An existing bindings file keeps its own; `reins config` changes it.
   */
  profile?: Profile;
  dryRun?: boolean;
  /** add the hook lines to an existing husky setup instead of proposing them */
  hooks?: boolean;
  /** on a terminal (any mode): ask before adding the hook lines (design §6); without it they are only proposed */
  confirmHooks?: Prompter;
  /**
   * Deny force push with lease to the agents on this machine (024 S-26a). Given by update, which asks; else
   * the answer recorded in `.loctx/bindings.local.yaml`, else asked on a terminal, else deny.
   */
  forceWithLease?: ForceWithLease;
  cwd?: string;
  asker: Asker;
  /**
   * Screens for the manual questions (design §9). Given only when stdin and stdout are terminals,
   * mode is manual and the output is not JSON; otherwise the questions go through `asker`.
   */
  prompter?: Prompter;
  /** tests: replace tool detection */
  detectVendors?: () => Vendor[];
  now?: Date;
  /** migrate installs over an old harness it is about to move away */
  overExisting?: boolean;
  /** update: delete upstream-owned files this version no longer ships */
  retire?: boolean;
  /** update: overwrite generated files edited by hand */
  force?: boolean;
  /** update, dry run: contents it would have written first (the converted bindings), for the plan */
  pending?: { path: string; content: string }[];
  /** update, dry run: paths it would have deleted first (0.x skills, agent files), for the plan */
  pendingDeletes?: string[];
  /** `update` from a 0.3 harness older than 0.3.2: leave the AGENTS.md guide note once (design §5) */
  tidy?: boolean;
  /** `update` from 0.3 to 0.4: the reset note to leave in AGENTS.md once (design §7) */
  resetNote?: string;
}

export interface InstallResult {
  root: string;
  generation: Generation;
  refused?: string;
  /** The user left a screen: nothing was written. */
  cancelled?: boolean;
  applied?: Applied;
  generated?: GenWriteResult;
  notes: string[];
}

/** Upstream harness files installed into `.agents/harness/` (design §1): everything but seeds and the changelog. */
export function harnessFiles(all: string[]): string[] {
  return all.filter((f) => !f.startsWith('knowledge-seeds/') && f !== 'CHANGELOG.md');
}

/** Folders under `.agents/harness/` that upstream owns; a file there that upstream no longer ships is retired. */
const UPSTREAM_DIRS = ['policy/', 'roles/', 'schemas/', 'templates/'];

/** Harness files the project owns; update never touches them. */
export const PROJECT_OWNED = new Set([
  'bindings.yaml',
  'gates.yaml',
  'install.yaml',
  'generated.yaml',
]);

/** Installed upstream-owned files this version no longer ships (an older reins wrote them). */
export function retiredFiles(installed: string[], upstream: string[]): string[] {
  const keep = new Set(harnessFiles(upstream));
  return installed.filter(
    (f) =>
      !keep.has(f) &&
      !PROJECT_OWNED.has(f) &&
      (f === 'CHANGELOG.md' || UPSTREAM_DIRS.some((d) => f.startsWith(d))),
  );
}

/** The hook tool the project already uses (design §6), if any. */
export function hookTool(root: string): 'husky' | 'lefthook' | 'pre-commit' | null {
  if (existsSync(join(root, '.husky'))) return 'husky';
  if (
    ['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml'].some((f) =>
      existsSync(join(root, f)),
    )
  )
    return 'lefthook';
  if (existsSync(join(root, '.pre-commit-config.yaml'))) return 'pre-commit';
  return null;
}

/**
 * `gates.yaml` as install writes it (design §5, spec 025 D-2): schema 2, the areas, then each gate with the
 * area of where it was found (none: it always runs), in order. Block style only: the gate script reads no other.
 */
export function buildGates(
  root: string,
  gates: { name: string; cmd: string; from: string; optional?: boolean; areas?: string[] }[],
  areas: Areas = {},
): string {
  const doc = {
    schema: 'reins/gates@2',
    ...(Object.keys(areas).length ? { areas } : {}),
    gates: Object.fromEntries(
      gates.map((g) => [
        g.name,
        {
          cmd: g.cmd,
          from: g.from,
          ...(g.optional ? { optional: true } : {}),
          ...(g.areas?.length ? { areas: g.areas } : {}),
        },
      ]),
    ),
    order: gates.map((g) => g.name),
    mutating_forbidden: true,
    evidence: 'raw',
  };
  void root;
  return `# discovered by reins install — the gate script reads only this file (design §5); a gate without areas always runs\n${stringify(doc, { lineWidth: 0 })}`;
}

/** The stub install leaves; migrate may replace it with the project's real raw roadmap. */
export const ROADMAP_STUB =
  '# ROADMAP (local)\n\n— 산발적 아이디어를 여기에. 확정되면 docs/ROADMAP.md\n';

const LOCTX_README = `# .loctx — 이 머신·이 개발자만 (gitignore)

| 경로 | 무엇 | 지우는 때 |
|---|---|---|
| intent/<date>_<slug>.md | 아이디어 하나의 메모 (조사, 반론, 질문과 답). 상태는 idea, adopted, dropped | 사용자 |
| ROADMAP.local.md | 날 것의 아이디어. 사용자와 정리되면 docs/ROADMAP.md | 사용자 |
| history/<version>.md | 버전마다 한 장: 결정(decisions:)과 재개 지점 | 지우지 않음 |
| reports/<version>/ | 검사 원본 로그, 다른 모델에 보낸 요청과 답 | 회고 뒤 (history에 요약한 다음), 회고를 하지 않으면 사용자 |
| reports/gates/<tree>.log | 훅이 돌린 검사의 출력 (.agents/harness/run-gates.sh; 커밋의 트리 해시가 파일 이름) | 회고 뒤, 회고를 하지 않으면 사용자 |
| context/ | 개인 컨텍스트 — 대화·메모 | 사용자 |
| bindings.local.yaml | 나만 쓰는 모델 할당 (있으면 팀 설정보다 우선) | 사용자 |
`;

type Tool = Vendor['name'];
const TOOL_NAMES: Tool[] = ['claude', 'openai', 'google', 'gemini', 'copilot', 'cursor'];

/** The gate commands, in order, as hook lines (design §6). */
/** The git hooks reins proposes the gates for. */
const HOOK_STAGES = ['pre-commit', 'pre-push'] as const;

/** A `reins:begin hooks` block in a hook file, with its body. */
const HOOK_BLOCK = /# reins:begin hooks\n([\s\S]*?)# reins:end hooks/g;

/**
 * Whether a hook file already runs the gate script for `stage` outside a reins block (024 S-19): a line
 * that is not a comment and, trimmed, reads `sh <path> <stage>`, the path as written, with `./`, or quoted.
 */
export function runsGateScript(text: string, stage: string): boolean {
  const paths = [GATE_SCRIPT, `./${GATE_SCRIPT}`].flatMap((p) => [p, `'${p}'`, `"${p}"`]);
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .some((l) => !l.startsWith('#') && paths.some((p) => l === `sh ${p} ${stage}`));
}

/** The parsed lefthook or pre-commit configuration files of the root; unreadable ones are left out. */
function hookConfigs(root: string, tool: 'lefthook' | 'pre-commit'): unknown[] {
  const files =
    tool === 'lefthook'
      ? ['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml', 'lefthook-local.yml']
      : ['.pre-commit-config.yaml'];
  const out: unknown[] = [];
  for (const f of files.filter((x) => existsSync(join(root, x))))
    try {
      out.push(parse(readFileSync(join(root, f), 'utf8')));
    } catch {
      // unreadable: nothing in it counts, so the line is proposed
    }
  return out;
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Whether a command value is the gate script for `stage`: `sh <path> <stage>`, the path quoted or with `./`. */
export function isGateCommand(cmd: unknown, stage: string): boolean {
  if (typeof cmd !== 'string') return false;
  // only horizontal space is evened out: a newline is a command boundary for the shell (review 10)
  const c = cmd.trim().replace(/[ \t]+/g, ' ');
  return new RegExp(`^sh (['"]?)(\\./)?\\.agents/harness/run-gates\\.sh\\1 ${stage}$`).test(c);
}

/** The `run:` values lefthook runs at `stage`: its `commands`, `jobs` (and job `group`s) and `scripts`' runners. */
function lefthookRuns(doc: unknown, stage: string): unknown[] {
  const hook = obj(obj(doc)?.[stage]);
  if (!hook) return [];
  const runs: unknown[] = [];
  for (const c of Object.values(obj(hook['commands']) ?? {})) runs.push(obj(c)?.['run']);
  const jobs = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const j of list) {
      runs.push(obj(j)?.['run']);
      jobs(obj(obj(j)?.['group'])?.['jobs']);
    }
  };
  jobs(hook['jobs']);
  return runs;
}

const PRE_COMMIT_STAGE: Record<string, string> = { commit: 'pre-commit', push: 'pre-push' };

/** The `entry` values pre-commit runs at `stage`: each hook's `stages`, else `default_stages`, else every stage. */
function preCommitEntries(doc: unknown, stage: string): unknown[] {
  const d = obj(doc);
  const defaults = Array.isArray(d?.['default_stages']) ? (d['default_stages'] as unknown[]) : null;
  const out: unknown[] = [];
  for (const repo of Array.isArray(d?.['repos']) ? (d['repos'] as unknown[]) : [])
    for (const h of Array.isArray(obj(repo)?.['hooks']) ? (obj(repo)!['hooks'] as unknown[]) : []) {
      const hook = obj(h);
      const stages = Array.isArray(hook?.['stages']) ? (hook['stages'] as unknown[]) : defaults;
      const runs =
        stages === null || stages.some((x) => (PRE_COMMIT_STAGE[String(x)] ?? String(x)) === stage);
      if (runs) out.push(hook?.['entry']);
    }
  return out;
}

/**
 * Whether the lefthook or pre-commit configuration already runs the gate script for `stage` (A-20): a
 * parsed `run:` (lefthook, under that hook) or `entry:` (pre-commit, for a hook that runs at that stage)
 * whose value is the gate command. Comments, names and other fields never count.
 */
export function configRunsGateScript(
  docs: unknown[],
  tool: 'lefthook' | 'pre-commit',
  stage: string,
): boolean {
  return docs.some((d) =>
    (tool === 'lefthook' ? lefthookRuns(d, stage) : preCommitEntries(d, stage)).some((c) =>
      isGateCommand(c, stage),
    ),
  );
}

/** A command that runs reins: what 0.x put into hooks and settings. */
export const RUNS_REINS =
  /@bluenyang\/reins|reins\.js\b|(^|[\s;&|])reins\s+(check|hook|gate|status)\b/;

/** A back or exit answer from a prompt. */
const isNav = (v: unknown): v is typeof BACK | typeof EXIT => v === BACK || v === EXIT;

/** `reins install` (design §9): place the harness, ask, propose hooks, mark onboarding. Never writes history. */
export async function runInstall(o: InstallOptions): Promise<InstallResult> {
  const root = repoRoot(o.cwd ?? process.cwd());
  const gen = generation(root);
  const notes: string[] = [];
  if ((gen === 'gen3' || gen === 'gen4') && !o.overExisting)
    return {
      root,
      generation: gen,
      notes,
      refused: `an existing ${gen} harness is here — run \`reins migrate\` instead`,
    };

  const up = packageHarness();
  const version = harnessVersion(up);
  const writes: Write[] = [];
  const add = (path: string, content: string, why: string) => writes.push({ path, content, why });
  const addIfMissing = (path: string, content: string, why: string) => {
    if (!existsSync(join(root, path))) add(path, content, why);
  };

  // 1. questions (manual) / detection (auto) — only for what does not exist yet
  const pendingBindings = o.pending?.find((p) => p.path === '.agents/harness/bindings.yaml');
  const team = pendingBindings
    ? { doc: parse(pendingBindings.content) as BindingsV2 }
    : readTeam(root);
  const hasBindings = team.doc !== null;
  const hasGates = existsSync(join(root, '.agents/harness/gates.yaml'));
  const pinPath = join(root, '.agents/harness/install.yaml');
  const pinned = existsSync(pinPath)
    ? (parse(readFileSync(pinPath, 'utf8')) as
        | ({ language?: string } & Record<string, unknown>)
        | null)
    : null;
  const vs = (o.detectVendors ?? vendors)();
  const detected = vs.filter((v) => v.detected).map((v) => v.name);
  const use = new Set<Tool>(['claude']); // claude is the floor (R22)
  const screens = o.mode === 'manual' ? o.prompter : undefined;
  const line = askerPrompter(o.asker); // the piped, line-based form
  const cancelled = (): InstallResult => ({ root, generation: gen, notes, cancelled: true });
  if (!hasBindings && !team.v1) {
    if (screens) {
      const picked = await screens.multiselect<Tool>({
        message: 'Agent tools you use (claude is always on)',
        options: TOOL_NAMES.map((n) => ({
          value: n,
          label: n,
          hint: n === 'claude' ? 'always' : detected.includes(n) ? 'detected' : undefined,
        })),
        initial: ['claude', ...detected.filter((d) => d !== 'claude')],
      });
      if (isNav(picked)) return cancelled();
      for (const v of picked) use.add(v);
    } else {
      const ans = await line.text({
        message: `agent tools you use (${TOOL_NAMES.join(',')}) — detected: ${detected.join(',') || 'none'}`,
        initial: ['claude', ...detected.filter((d) => d !== 'claude')].join(','),
      });
      for (const v of String(ans)
        .split(',')
        .map((s) => s.trim()))
        if ((TOOL_NAMES as string[]).includes(v)) use.add(v as Tool);
    }
  }
  // the profile of a new bindings file: asked on a terminal only; piped and non-interactive runs take light
  let profile: Profile = o.profile ?? profileOf(team.doc);
  if (!hasBindings && !team.v1 && !o.profile && screens) {
    const pick = await screens.select<Profile>({
      message: 'Profile of the harness',
      options: [
        { value: 'light', label: 'light', hint: 'skill bodies only (default)' },
        {
          value: 'full',
          label: 'full',
          hint: 'adds step-by-step references, role files and rs-* agents — for smaller models',
        },
      ],
      initial: 'light',
    });
    if (isNav(pick)) return cancelled();
    profile = pick;
  }
  if (hasBindings && o.profile && o.profile !== profileOf(team.doc)) {
    profile = profileOf(team.doc);
    notes.push(
      `profile stays ${profile} (bindings.yaml) — change it with \`reins config\` (profile)`,
    );
  }

  // 2. upstream harness files of this profile (the role files only in full)
  for (const f of harnessFiles(listFiles(up)).filter((x) => harnessInProfile(x, profile)))
    add(`.agents/harness/${f}`, readFileSync(join(up, f), 'utf8'), 'upstream harness');
  let language = pinned?.language;
  if (language === undefined) {
    if (screens) {
      const pick = await screens.select<string>({
        message: 'Language of documents you read',
        options: [
          { value: 'ko', label: 'ko' },
          { value: 'en', label: 'en' },
          { value: 'other', label: 'other', hint: 'type a language code' },
        ],
        initial: 'ko',
      });
      if (isNav(pick)) return cancelled();
      if (pick === 'other') {
        const typed = await screens.text({ message: 'Language code (ko, en, …)', initial: 'ko' });
        if (isNav(typed)) return cancelled();
        language = typed.trim() || 'ko';
      } else language = pick;
    } else
      language = String(
        await line.text({
          message: 'language of documents the user reads (ko, en, …)',
          initial: 'ko',
        }),
      );
  }
  if (!hasGates) {
    const proposal = discoverGates(root);
    const reasonsOf = (name: string) =>
      proposal.candidates.find((c) => c.name === name)?.reasons ?? [];
    const gateList = proposal.gates.map((g) => `${g.name}=${g.cmd}`).join(', ') || 'none found';
    const gateQ = `gates found: ${gateList} — use them?`;
    const gateAns = await (screens ?? line).confirm({ message: gateQ, initial: true });
    if (isNav(gateAns)) return cancelled();
    if (!gateAns) notes.push('gates not confirmed — edit .agents/harness/gates.yaml');
    let chosen: typeof proposal.proposals = [];
    if (proposal.proposals.length) {
      const listing = proposal.proposals.map((g) => `${g.name}=${g.cmd}`).join('; ');
      if (o.mode === 'manual') {
        let names: Set<string>;
        if (screens) {
          const picked = await screens.multiselect<string>({
            message: 'Other gate candidates to add (not chosen by default)',
            options: proposal.proposals.map((g) => ({
              value: g.name,
              label: g.name,
              hint: [g.cmd, ...reasonsOf(g.name)].join(' — '),
            })),
            initial: [],
          });
          if (isNav(picked)) return cancelled();
          names = new Set(picked);
        } else {
          const pick = String(
            await line.text({
              message: `subdirectory gates (names, comma-separated; empty: none) — ${listing}`,
              initial: '',
            }),
          );
          names = new Set(
            pick
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean),
          );
        }
        chosen = proposal.proposals.filter((g) => names.has(g.name));
        if (o.dryRun)
          notes.push(`subdirectory gates offered (names are asked in a real run): ${listing}`);
        for (const n of names)
          if (!chosen.some((g) => g.name === n)) notes.push(`no such subdirectory gate: ${n}`);
      } else
        notes.push(
          `subdirectory gates not added (auto mode): ${listing} — add with \`reins config gates --add <name>\``,
        );
    }
    for (const x of proposal.excluded) notes.push(`excluded from gates: ${x.name} (${x.why})`);
    // what another script or gate already runs is shown, never chosen (024 S-9, S-10)
    for (const c of proposal.candidates.filter((x) => x.status === 'covered'))
      notes.push(`not a gate of its own: ${c.name} — ${c.reasons.join('; ')}`);
    const written = [...(gateAns ? proposal.gates : []), ...chosen];
    add('.agents/harness/gates.yaml', buildGates(root, written, proposal.areas), 'declared gates');
    const areaNames = Object.keys(proposal.areas);
    if (areaNames.length)
      notes.push(
        `gate areas: ${areaNames.join(', ')} — a gate without areas always runs; set them with \`reins config gates --area <gate>=<area,…>\` or the gates skill`,
      );
  }

  // 3. settings: a new bindings file in single mode (an old one is converted by update)
  let doc = team.doc;
  if (!doc && !team.v1) {
    doc = defaultBindings(
      vs.map((v) => ({ name: v.name, cli: v.cli, use: use.has(v.name) })),
      profile,
    );
    add(
      '.agents/harness/bindings.yaml',
      `# reins model assignment (design §5) — the user changes it with \`reins config\`; nothing reads it while you work\n${stringify(doc)}`,
      `model assignment (single mode, profile ${profile})`,
    );
  }
  const { tier: _tier, ...keep } = pinned ?? {};
  // the default branch, for the deny rules on pushing to it (design §6): read once, then kept
  const branch =
    typeof keep['default_branch'] === 'string' ? keep['default_branch'] : defaultBranch(root);
  if (!branch)
    notes.push(
      'default branch not found (no origin/HEAD, no single main or master) — pushes to both main and master are denied; set `default_branch:` in .agents/harness/install.yaml and run `reins update`',
    );
  add(
    '.agents/harness/install.yaml',
    `# version pin and install settings (R25) — read by reins update\n${stringify({ ...keep, schema: 'reins/install@1', version, cli: packageVersion(), mode: o.mode, language, ...(branch ? { default_branch: branch } : {}) })}`,
    'version pin',
  );

  // 4. layout skeleton (design §1); never overwrite project files. `.agents/intent/` and `.agents/audit/`
  // are 0.3's records: kept where they are, never made anew (an audit a person asks for makes its folder)
  addIfMissing('.agents/spec/.gitkeep', '', 'specs and plans');
  addIfMissing('.agents/knowledge/.gitkeep', '', 'explicit knowledge');
  for (const s of stacks(root)) {
    const seeds = join(up, 'knowledge-seeds', s);
    if (existsSync(seeds))
      for (const f of listFiles(seeds))
        addIfMissing(
          `.agents/knowledge/${f}`,
          readFileSync(join(seeds, f), 'utf8'),
          `seed for ${s}`,
        );
  }
  add('.loctx/.gitignore', '*\n', 'double ignore');
  add('.loctx/README.md', LOCTX_README, 'local workspace layout and lifetimes');
  addIfMissing('.loctx/ROADMAP.local.md', ROADMAP_STUB, 'raw roadmap');

  // skills: upstream-owned copies under the Agent Skills path (references/ in the full profile only)
  const skillsUp = packageSkills();
  if (existsSync(skillsUp))
    for (const name of readdirSync(skillsUp).toSorted()) {
      if (PLUGIN_ONLY.has(name) || !existsSync(join(skillsUp, name, 'SKILL.md'))) continue;
      for (const f of listFiles(join(skillsUp, name)).filter((x) => skillFileInProfile(x, profile)))
        add(
          `.agents/skills/${name}/${f}`,
          readFileSync(join(skillsUp, name, f), 'utf8'),
          'upstream skill',
        );
    }

  const gi = existsSync(join(root, '.gitignore'))
    ? readFileSync(join(root, '.gitignore'), 'utf8')
    : '';
  if (!/^\/?\.loctx\/?$/m.test(gi))
    add(
      '.gitignore',
      `${gi.replace(/\s*$/, '')}\n\n# reins local workspace\n.loctx/\n`,
      'keep .loctx out of git',
    );

  // 4b. .claude/memory is never moved or drafted (design §8): the PM proposes knowledge in the retro
  if (existsSync(join(root, '.claude/memory')))
    notes.push(
      '.claude/memory found — left as it is; the PM can propose knowledge entries from it in a retro',
    );

  // 4c. a release: draft from dispatchable workflows — proposal only, never written
  notes.push(...releaseDraftNotes(draftRelease(root)));

  // 5. hooks: one line per stage that calls the project's gate script (design §6)
  const tool = hookTool(root);
  const gatesPath = join(root, '.agents/harness/gates.yaml');
  const gated =
    requiredGates(
      writes.find((w) => w.path === '.agents/harness/gates.yaml')?.content ??
        (existsSync(gatesPath) ? readFileSync(gatesPath, 'utf8') : undefined),
    ).length > 0;
  if (gated && tool === 'husky') {
    const files = HOOK_STAGES.map((stage) => {
      const p = join(root, '.husky', stage);
      return { stage, cur: existsSync(p) ? readFileSync(p, 'utf8') : '' };
    });
    // a stage is hooked by a reins block or by the gate line written outside one (024 S-19)
    const missing = files.filter(
      (f) => !f.cur.includes('# reins:begin hooks') && !runsGateScript(f.cur, f.stage),
    );
    let addHooks = !!o.hooks;
    if (missing.length && !addHooks && o.confirmHooks && !o.dryRun) {
      const yes = await o.confirmHooks.confirm({
        message: `Add the project gates to husky pre-commit and pre-push? (${hookLine('<stage>')})`,
        initial: true,
      });
      if (yes === EXIT) return cancelled();
      addHooks = yes === true;
    }
    for (const { stage, cur } of files) {
      const gateLine = hookLine(stage);
      if (cur.includes('# reins:begin hooks')) {
        // a block an earlier reins wrote: its body becomes the one line. A block that runs reins is 0.x
        // and `update` removes it as a whole; one that already is the line stays.
        const held: string[] = [];
        const next = cur.replace(HOOK_BLOCK, (block, body: string) => {
          if (RUNS_REINS.test(body) || body.trim() === gateLine) return block;
          held.push(...body.split('\n').filter((l) => l.trim()));
          return `# reins:begin hooks\n${gateLine}\n# reins:end hooks`;
        });
        if (next === cur) continue;
        add(`.husky/${stage}`, next, 'hook: the gate script');
        notes.push(
          `.husky/${stage}: the reins hooks block now calls the gate script — it held: ${held.join(' && ')} (move a line of your own outside the block)`,
        );
      } else if (addHooks && !runsGateScript(cur, stage))
        add(
          `.husky/${stage}`,
          `${cur.replace(/\s*$/, '')}\n# reins:begin hooks\n${gateLine}\n# reins:end hooks\n`.replace(
            /^\n/,
            '',
          ),
          'hook: the gate script',
        );
    }
    if (missing.length && !addHooks)
      notes.push(
        `hook proposal (husky): add \`${hookLine('pre-commit')}\` to .husky/pre-commit and \`${hookLine('pre-push')}\` to .husky/pre-push; re-run with --hooks to add them`,
      );
  } else if (gated && (tool === 'lefthook' || tool === 'pre-commit')) {
    // a config that already runs the gate script for a stage is not proposed it again (0.3.4-rc.2, A-20)
    const docs = hookConfigs(root, tool);
    const missing = HOOK_STAGES.filter((s) => !configRunsGateScript(docs, tool, s));
    if (missing.length && tool === 'lefthook')
      notes.push(
        `hook proposal (lefthook): ${missing.map((s) => `under \`${s}: commands:\` add \`gates: { run: ${hookLine(s)} }\``).join(', and ')} (reins proposes lefthook lines only; add them to its config yourself)`,
      );
    else if (missing.length)
      notes.push(
        `hook proposal (pre-commit): under \`repos:\` add \`- repo: local\` with ${missing.map((s) => `a hook \`{ id: gates${s === 'pre-push' ? '-push' : ''}, name: project gates, entry: ${hookLine(s)}, language: system, pass_filenames: false, stages: [${s}] }\``).join(' and ')} (reins proposes pre-commit lines only; add them to its config yourself)`,
      );
  } else if (gated)
    notes.push(
      `no hook tool found — the PM asks which one to use during onboarding; whichever it is runs \`${hookLine('pre-commit')}\` and \`${hookLine('pre-push')}\``,
    );

  // 6. AGENTS.md: managed blocks, the onboarding note; CLAUDE.md pointer
  const agentsPath = join(root, 'AGENTS.md');
  const before = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '# AGENTS.md\n';
  const blocks = renderBlocks(up, doc ?? defaultBindings([]), String(language ?? 'ko'));
  const br = applyBlocks(before, blocks);
  let agents = br.text;
  // a reconcile note already sends the PM to `onboard`; one note is enough
  if (!/<!-- reins:onboarding done -->/.test(agents) && !agents.includes('<!-- reins:reconcile'))
    agents = placeNote(agents, onboardingNote(tool === null), 'onboarding');
  // an install from before the AGENTS.md guide gets its note once; a pending onboarding or reconcile
  // follows the guide anyway (design §5)
  if (
    o.tidy &&
    !agents.includes('<!-- reins:tidy') &&
    !agents.includes(ONBOARDING_PENDING) &&
    !agents.includes(RECONCILE_PENDING)
  ) {
    agents = placeNote(agents, tidyNote(), 'tidy');
    notes.push(
      'AGENTS.md has a note about the AGENTS.md guide — the PM sorts the project sections with the user in the next conversation',
    );
  }
  // a pending tidy or reset note gets this version's wording (the marker stays pending)
  if (agents.includes('<!-- reins:tidy pending -->'))
    agents = refreshNote(agents, tidyNote(), 'tidy');
  if (o.resetNote) agents = refreshNote(agents, o.resetNote, 'reset');
  // an update from 0.3 leaves the reset to-do once, whatever else is pending: onboard handles each marker
  if (o.resetNote && !agents.includes('<!-- reins:reset')) {
    agents = placeNote(agents, o.resetNote, 'reset');
    notes.push(
      'AGENTS.md has a reins:reset note — the onboard skill goes through its to-do list with the user in the next conversation',
    );
  }
  if (agents !== before)
    add(
      'AGENTS.md',
      agents,
      `managed blocks: ${[...br.inserted, ...br.replaced].join(', ') || (br.moved ? 'put in order' : 'onboarding')}${br.removed.length ? `; removed: ${br.removed.join(', ')}` : ''}`,
    );
  for (const s of br.skipped) notes.push(`AGENTS.md block "${s.name}" not placed: ${s.why}`);
  const claude = join(root, 'CLAUDE.md');
  if (!existsSync(claude)) add('CLAUDE.md', '@AGENTS.md\n', 'Claude Code reads AGENTS.md');
  else if (!readFileSync(claude, 'utf8').includes('@AGENTS.md'))
    notes.push('CLAUDE.md does not import @AGENTS.md — add it');

  // 7. legacy workspace — migrate owns it
  if (existsSync(join(root, '.ai')) && !o.overExisting)
    notes.push('legacy workspace .ai/ found — left untouched; run `reins migrate` to move it');
  notes.push(
    'next: open your agent in this repository — the onboarding note in AGENTS.md starts the first conversation',
  );

  // 8. apply
  const applied = apply(root, writes, !!o.dryRun);
  const retired: string[] = [];
  if (o.retire) {
    const harnessDir = join(root, '.agents/harness');
    const here = existsSync(harnessDir) ? listFiles(harnessDir) : [];
    for (const f of retiredFiles(
      here,
      listFiles(up).filter((x) => harnessInProfile(x, profile)),
    )) {
      retired.push(`.agents/harness/${f}`);
      applied.removed.push(`.agents/harness/${f}`);
      if (o.dryRun) continue;
      rmSync(join(harnessDir, f), { force: true });
      for (let d = dirname(join(harnessDir, f)); d !== harnessDir; d = dirname(d)) {
        try {
          rmdirSync(d);
        } catch {
          break;
        }
      }
    }
  }

  // 8b. update: what this profile leaves out — the skills' references/ in light (the role files retire above)
  if (o.retire)
    for (const p of outOfProfile(root, profile).filter((x) => !applied.removed.includes(x))) {
      retired.push(p);
      applied.removed.push(p);
      if (!o.dryRun) removeFiles(root, [p]);
    }

  // 9. generated files from the installed harness (design §6) — never over a file reins did not write
  // a dry run computes the same plan without writing, so update can show hand-edited files first
  const rd = o.dryRun
    ? overlayReader(
        workTreeReader(root),
        [...(o.pending ?? []), ...writes],
        [...retired, ...(o.pendingDeletes ?? [])],
      )
    : workTreeReader(root);
  // the 0.3.3 team rule this run takes out of .claude/settings.json (024 revision 1)
  const hadTeamLease = (readManifest(root).owned?.['.claude/settings.json'] ?? []).includes(
    'Bash(git push --force-with-lease *)',
  );
  const generated = writeGenerated(root, generateVendorFiles(root, rd), !!o.dryRun, !!o.force);
  if (generated) {
    // a generated file that was there before this run is a changed one, not a new one (022 S-28)
    const fresh = new Set(generated.created);
    for (const p of generated.written) {
      const into = fresh.has(p) ? applied.created : applied.changed;
      if (!applied.created.includes(p) && !applied.changed.includes(p)) into.push(p);
    }
    applied.removed.push(...generated.removed);
    for (const r of generated.refused) notes.push(`left alone ${r.path}: ${r.why}`);
  }
  // a person's own delegation table follows the delegation block just written (spec 020 S-2)
  const hadLocal = existsSync(join(root, LOCAL_DELEGATION));
  const local = syncLocalDelegation(root, !!o.dryRun);
  if (local === 'removed') applied.removed.push(LOCAL_DELEGATION);
  else if (local) (hadLocal ? applied.changed : applied.created).push(LOCAL_DELEGATION);

  // 10. force push with lease, per person (024 S-26a): asked once, kept in .loctx, written to settings.local.json
  const recorded = recordedForceWithLease(root);
  let lease = o.forceWithLease ?? recorded;
  let answered = !!o.forceWithLease || !!recorded;
  // only on a terminal (screens, or the hook confirmation); piped answers keep the unrecorded default (review 6)
  const asks = o.confirmHooks ?? screens;
  if (!lease && asks && !o.dryRun) {
    const yes = await asks.confirm({ message: FORCE_WITH_LEASE_QUESTION, initial: true });
    if (yes === EXIT) return cancelled();
    lease = yes === false ? 'allow' : 'deny';
    answered = true;
  }
  const fp = applyLocalForcePush(root, lease ?? 'deny', !!o.dryRun, answered);
  notes.push(
    hadTeamLease ? `${fp.note} — the team .claude/settings.json no longer denies it` : fp.note,
  );
  return { root, generation: gen, applied, generated, notes };
}
