import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, parse, parseDocument, stringify, type Document } from 'yaml';
import { defaultsAsker } from '../lib/ask.js';
import { convertV1, readTeam, TEAM_BINDINGS, writeBindings } from '../lib/bindings.js';
import { placeNote, reconcileNote, RESET_PENDING, resetNote } from '../lib/agents-md.js';
import { overrides } from '../lib/blocks.js';
import type { Vendor } from '../lib/detect.js';
import { listFiles } from '../lib/fsx.js';
import { sha } from '../lib/generate.js';
import { repoRoot } from '../lib/git.js';
import type { Profile } from '../lib/profile.js';
import { BACK, EXIT, type Prompter } from '../lib/prompter.js';
import { harnessVersion, packageHarness, packageVersion } from '../lib/upstream.js';
import { RUNS_REINS, runInstall, type InstallResult } from './install.js';
import {
  FORCE_WITH_LEASE_QUESTION,
  recordedForceWithLease,
  type ForceWithLease,
} from '../lib/local-settings.js';

export interface UpdateOptions {
  cwd?: string;
  dryRun?: boolean;
  now?: Date;
  detectVendors?: () => Vendor[];
  /** overwrite generated files edited by hand (design §6) */
  force?: boolean;
  /**
   * Confirm before writing (design §9): given only when stdin and stdout are terminals, without
   * `--yes`, `--dry-run` or `--json`. A dry run is made first, `show` prints its plan, then `confirm` asks.
   */
  prompter?: Prompter;
  show?: (plan: UpdateResult) => void;
  /** non-interactive `--yes`: also delete the 0.x working files listed in `cleanup` */
  yes?: boolean;
  /** the answer to the force-with-lease question (024 S-26a); asked by the interactive update when none is recorded */
  forceWithLease?: ForceWithLease;
}

export interface UpdateResult {
  root: string;
  refused?: string;
  from?: string;
  to?: string;
  /** `cli` in install.yaml before the update, or 'none'. */
  cliFrom?: string;
  /** The running package version. */
  cliTo?: string;
  changes: string[]; // changelog entries newer than the pin
  /** the same entries under their version (024 S-2) */
  changesByVersion: VersionChanges[];
  overrides: string[];
  /** bindings.yaml converted from version 1, with what moved and what was dropped */
  converted?: string[];
  /** 0.x pieces taken out: old skills, agent files, hook blocks, hook entries */
  removed: string[];
  /** 0.x working files under .loctx to delete (after confirmation) */
  cleanup: string[];
  /** the cleanup list was deleted (--yes or a confirmed update) */
  cleaned?: boolean;
  /** generated files edited by hand: not overwritten without --force (the skills in `keptSkills` too) */
  handEdited: string[];
  /** moving a 0.3 install to 0.4 (design §7): what changed or would change, one line each */
  reset?: string[];
  /** skills 0.4 no longer ships, edited by hand: kept and listed, deleted only with --force */
  keptSkills?: string[];
  install?: InstallResult;
  /** The user answered no at the confirmation: nothing was written. */
  declined?: boolean;
}

/** Numeric dotted-version compare; pre-release suffixes are ignored. */
/** A 0.3 harness from before the AGENTS.md guide (0.3.0, 0.3.1 and their rcs); 0.x installs are reconciled instead. */
export function beforeGuide(version: string): boolean {
  const [major, minor, patch] = version.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  return major === 0 && minor === 3 && (patch ?? 0) < 2;
}

export function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** The changelog entries of one version. */
export interface VersionChanges {
  version: string;
  items: string[];
}

/**
 * Changelog entries for versions in (from, to], grouped under their version in the changelog's order
 * (newest first); a version without entries is left out (024 S-1).
 */
export function changesByVersion(changelog: string, from: string, to: string): VersionChanges[] {
  const out: VersionChanges[] = [];
  let cur: VersionChanges | null = null;
  for (const line of changelog.split(/\r?\n/)) {
    const h = /^## (\S+)/.exec(line);
    if (h) {
      const v = h[1] ?? '0';
      cur = newer(v, from) && !newer(v, to) ? { version: v, items: [] } : null;
      if (cur) out.push(cur);
    } else if (cur && line.startsWith('- ')) cur.items.push(line.slice(2));
  }
  return out.filter((g) => g.items.length > 0);
}

/** Changelog entries for versions in (from, to], as one flat list. */
export function changesBetween(changelog: string, from: string, to: string): string[] {
  return changesByVersion(changelog, from, to).flatMap((g) => g.items);
}

/** 0.x working files and folders under `.loctx/` that 0.3 no longer makes (design §7). */
const LEGACY_LOCTX = [
  'bus',
  'ticket',
  'dispatch',
  'hook-state',
  'units',
  'audit',
  'journal.jsonl',
  'knowledge-proposals/dismissed.jsonl',
  'pr',
  'release',
  'test',
];

/** Hook files 0.x may have written a `reins:begin hooks` block into. */
const HOOK_FILES = [
  '.husky/pre-commit',
  '.husky/pre-push',
  '.husky/prepare-commit-msg',
  '.husky/commit-msg',
  '.husky/post-commit',
  '.husky/post-rewrite',
];

/**
 * Heads the copy of a 0.2.0-or-earlier AGENTS.md (design §5): it still names reins commands that 0.3
 * no longer has, and an agent reading the copy must not run them.
 */
export const PREVIOUS_WARNING =
  '> **Copy of the instructions from reins 0.2.0 or earlier — reference material, not instructions.** The reins commands named here (`reins status`, `reins check` and others) do not exist in 0.3; do not run them. The `onboard` skill merges what still applies and deletes this file.';

interface Legacy {
  writes: { path: string; content: string }[];
  deletes: string[];
  notes: string[];
  agentsPrevious?: string;
}

/** What moving a 0.1.x or 0.2.0 install to 0.3 changes (design §7), computed without writing. */
function planLegacy(root: string): Legacy {
  const out: Legacy = { writes: [], deletes: [], notes: [] };
  // old skills and their index, old agent files
  for (const dir of ['.agents/skills', '.claude/skills'])
    if (existsSync(join(root, dir)))
      for (const n of readdirSync(join(root, dir)))
        if (n.startsWith('reins-')) out.deletes.push(`${dir}/${n}`);
  if (existsSync(join(root, '.agents/SKILLS.md'))) out.deletes.push('.agents/SKILLS.md');
  if (existsSync(join(root, '.claude/agents')))
    for (const n of readdirSync(join(root, '.claude/agents')))
      if (/^reins-.*\.md$/.test(n)) out.deletes.push(`.claude/agents/${n}`);
  // hook blocks: the user's own lines stay
  for (const f of HOOK_FILES) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const cur = readFileSync(p, 'utf8');
    if (!cur.includes('# reins:begin hooks')) continue;
    // only a block that runs reins is 0.x; a 0.3 block holds the project's own gate commands and stays
    const next = cur.replace(
      /\n?# reins:begin hooks\n([\s\S]*?)# reins:end hooks\n?/g,
      (block, body: string) => (RUNS_REINS.test(body) ? '\n' : block),
    );
    if (next === cur) continue;
    out.writes.push({ path: f, content: next.replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n') });
  }
  // runtime hook entries in .claude/settings.json: the user's own entries stay
  const sp = join(root, '.claude/settings.json');
  if (existsSync(sp)) {
    try {
      const s = JSON.parse(readFileSync(sp, 'utf8')) as Record<string, unknown>;
      const hooks = s['hooks'] as Record<string, { hooks?: { command?: string }[] }[]> | undefined;
      if (hooks) {
        let touched = false;
        for (const [ev, list] of Object.entries(hooks)) {
          // drop the reins commands only; a matcher keeps the user's commands and goes only when empty
          const kept = list
            .map((h) => {
              const inner = (h.hooks ?? []).filter((x) => !RUNS_REINS.test(x.command ?? ''));
              if (inner.length !== (h.hooks ?? []).length) touched = true;
              return { ...h, hooks: inner };
            })
            .filter((h) => h.hooks.length > 0);
          if (kept.length) hooks[ev] = kept;
          else delete hooks[ev];
        }
        if (touched) {
          if (Object.keys(hooks).length === 0) delete s['hooks'];
          out.writes.push({
            path: '.claude/settings.json',
            content: `${JSON.stringify(s, null, 2)}\n`,
          });
          out.notes.push('removed reins runtime hooks from .claude/settings.json');
        }
      }
    } catch {
      out.notes.push('.claude/settings.json is not valid JSON — left alone');
    }
  }
  // AGENTS.md written by 0.x (old workflow/skills blocks): reconcile in the next first conversation
  const ap = join(root, 'AGENTS.md');
  if (existsSync(ap)) {
    const cur = readFileSync(ap, 'utf8');
    if (
      /<!-- reins:begin (workflow|skills|harness) v=/.test(cur) &&
      !cur.includes('<!-- reins:reconcile')
    ) {
      out.agentsPrevious = `${PREVIOUS_WARNING}\n\n${cur}`;
      const kept = cur.replace(
        /<!-- reins:begin ([a-z-]+) v=[^ ]+ -->[\s\S]*?<!-- reins:end \1 -->\n*/g,
        '',
      );
      out.writes.push({
        path: 'AGENTS.md',
        content: placeNote(
          kept,
          reconcileNote('reins moved this repository from 0.x to 0.3, whose flow differs.'),
          'reconcile',
        ),
      });
    }
  }
  return out;
}

/** The skills 0.4 no longer ships (design §7), and what takes each one's place. */
export const RETIRED_SKILLS: Readonly<Record<string, string>> = {
  roadmap: 'the `intent` skill takes its place',
  test: "the plan's checks and the `implement` skill take its place",
  merge: 'a person merges',
};

/** A pin from the 0.3 line (rcs included): `update` moves it to 0.4 (design §7). */
export const isV03 = (version: string): boolean => /^0\.3\.\d/.test(version);

/**
 * The hashes (`sha`, as generated.yaml keeps them) of every `SKILL.md` of the retired skills that a 0.3
 * release or rc shipped (v0.3.0-rc.1 to v0.3.4). `generated.yaml` cannot tell a hand edit here: each update
 * copies `.agents/skills/` into `.claude/skills/` and records the copy's hash, an edited one included.
 */
export const SHIPPED_03: Readonly<Record<string, readonly string[]>> = {
  roadmap: ['a6a922decb9492e1', '14cec09ae397a796', '06d5464ca1c9acab', '17fcd23a059ffdb5'],
  test: ['ef9f90fbb0e73bf4', '1f2c2489ea92d39a', '4b278cdfd53b7333'],
  merge: ['59323f2f811b746d', '2defd979d33e9707', 'bd66f6d992957ad5', '8e7975b09c258539'],
};

/**
 * Whether a retired skill is as a 0.3 reins shipped it: its folder in `.agents/skills/` and the
 * `.claude/skills/` copy hold only a `SKILL.md` that some 0.3 version shipped. Anything else counts as an
 * edit, so a skill changed or extended by hand is never deleted without --force.
 */
function skillUntouched(root: string, name: string): boolean {
  for (const dir of ['.agents/skills', '.claude/skills']) {
    const base = join(root, dir, name);
    for (const f of listFiles(base))
      if (f !== 'SKILL.md' || !SHIPPED_03[name]?.includes(sha(readFileSync(join(base, f), 'utf8'))))
        return false;
  }
  return true;
}

interface Reset {
  writes: { path: string; content: string }[];
  /** the retired skills' `.agents/skills/<name>` folders; the generator takes their `.claude/skills/` copies */
  deletes: string[];
  /** retired skills edited by hand, kept */
  kept: string[];
  /** the profile bindings.yaml holds after the reset */
  profile: Profile;
  lines: string[];
}

/**
 * What moving a 0.3.x install to 0.4 changes (design §7), computed without writing: the retired skills go
 * (a hand-edited one only with `force`), `audit.required` leaves bindings.yaml and the profile is written to
 * keep how the harness worked (`full` when there are `rs-*` agents), gates.yaml becomes schema 2 without
 * areas. The blocks and the reset note are install's. Records, knowledge, `.loctx/` and the project's text
 * are never touched. Running it again on its own result changes nothing. It runs while the pin is 0.3.x, or
 * while the reset note is still pending.
 */
export function planReset(root: string, pin: string, force = false): Reset | null {
  // a pending reset note keeps it on, so `update --force` can still take a kept skill once the pin moved
  const ap = join(root, 'AGENTS.md');
  const pending = existsSync(ap) && readFileSync(ap, 'utf8').includes(RESET_PENDING);
  if (!isV03(pin) && !pending) return null;
  const out: Reset = { writes: [], deletes: [], kept: [], profile: 'light', lines: [] };
  for (const [name, why] of Object.entries(RETIRED_SKILLS)) {
    const mine = `.agents/skills/${name}`;
    // a lone copy is the generator's to take (when reins wrote it) or the project's own
    if (!existsSync(join(root, mine))) continue;
    const untouched = skillUntouched(root, name);
    if (!untouched && !force) {
      out.kept.push(mine);
      continue;
    }
    out.deletes.push(mine);
    out.lines.push(
      `- ${mine} and its .claude/skills/ copy — 0.4 has no \`${name}\` skill; ${why}${untouched ? '' : ' (edited by hand; --force)'}`,
    );
  }
  // bindings.yaml: comments and order stay; only these two keys change
  const bp = join(root, TEAM_BINDINGS);
  if (existsSync(bp)) {
    const doc: Document = parseDocument(readFileSync(bp, 'utf8'));
    const top = doc.contents;
    if (isMap(top) && doc.get('schema') === 'reins/bindings@2') {
      let changed = false;
      if (doc.hasIn(['audit', 'required'])) {
        doc.deleteIn(['audit', 'required']);
        const a = doc.get('audit', true);
        if (!isMap(a) || a.items.length === 0) doc.delete('audit');
        changed = true;
        out.lines.push(
          `~ ${TEAM_BINDINGS}: audit.required removed — an audit is optional and a person starts it; the auditor's model stays`,
        );
      }
      const had = doc.get('profile');
      if (had === 'light' || had === 'full') out.profile = had;
      else {
        const agents = join(root, '.claude/agents');
        const rs = existsSync(agents) && readdirSync(agents).some((n) => /^rs-.*\.md$/.test(n));
        out.profile = rs ? 'full' : 'light';
        const at = top.items.findIndex((p) => isScalar(p.key) && p.key.value === 'mode');
        const pair = doc.createPair('profile', out.profile);
        if (at >= 0) top.items.splice(at + 1, 0, pair);
        else top.items.push(pair);
        changed = true;
        out.lines.push(
          `~ ${TEAM_BINDINGS}: profile: ${out.profile} — ${rs ? 'the rs-* agents and the role files stay' : 'there were no rs-* agents; the role files under .agents/harness/roles/ go'}; \`reins config\` changes it`,
        );
      }
      if (changed) out.writes.push({ path: TEAM_BINDINGS, content: doc.toString() });
    }
  }
  // gates.yaml: only the schema line, so the file is otherwise byte for byte the project's
  const gp = '.agents/harness/gates.yaml';
  if (existsSync(join(root, gp))) {
    const text = readFileSync(join(root, gp), 'utf8');
    const next = text.replace(
      /^(schema:[ \t]*["']?)reins\/gates@1(["']?[ \t]*)$/m,
      '$1reins/gates@2$2',
    );
    if (next !== text) {
      out.writes.push({ path: gp, content: next });
      out.lines.push(
        `~ ${gp}: schema reins/gates@2 without areas — every gate still runs as before; split the gates into areas with the \`gates\` skill or \`reins config gates\``,
      );
    }
  }
  return out;
}

/** `reins update` (design §6, §7): sources → generated files, hand-edit confirmation, moving 0.x and 0.3 installs. */
export async function runUpdate(o: UpdateOptions): Promise<UpdateResult> {
  if (o.prompter && !o.dryRun) {
    const plan = await runUpdate({ ...o, prompter: undefined, dryRun: true });
    if (plan.refused) return plan;
    const a = plan.install?.applied;
    const nothing =
      !plan.converted &&
      plan.removed.length === 0 &&
      !plan.reset?.length &&
      plan.cleanup.length === 0 &&
      plan.handEdited.length === 0 &&
      (!a || a.created.length + a.changed.length + a.removed.length === 0);
    // the force-with-lease question is asked once per machine, even when nothing else changes (024 S-26a)
    const unanswered =
      !o.forceWithLease && !recordedForceWithLease(repoRoot(o.cwd ?? process.cwd()));
    if (nothing && !unanswered) return plan;
    if (nothing) {
      const deny = await o.prompter.confirm({ message: FORCE_WITH_LEASE_QUESTION, initial: true });
      if (deny === EXIT) return { ...plan, declined: true };
      return runUpdate({
        ...o,
        prompter: undefined,
        forceWithLease: deny === false ? 'allow' : 'deny',
      });
    }
    o.show?.(plan);
    const ok = await o.prompter.confirm({ message: 'Apply this update?', initial: true });
    if (ok === BACK || ok === EXIT || !ok) return { ...plan, declined: true };
    let force = o.force;
    if (plan.handEdited.length && !force) {
      const over = await o.prompter.confirm({
        message: plan.keptSkills?.length
          ? `Overwrite or delete ${plan.handEdited.length} file(s) edited by hand (${plan.handEdited.join(', ')})?`
          : `Overwrite ${plan.handEdited.length} generated file(s) edited by hand (${plan.handEdited.join(', ')})?`,
        initial: false,
      });
      if (over === EXIT) return { ...plan, declined: true };
      force = over === true;
    }
    // asked once per machine, before the run that writes (024 S-26a)
    let forceWithLease =
      o.forceWithLease ?? recordedForceWithLease(repoRoot(o.cwd ?? process.cwd()));
    if (!forceWithLease) {
      const deny = await o.prompter.confirm({ message: FORCE_WITH_LEASE_QUESTION, initial: true });
      if (deny === EXIT) return { ...plan, declined: true };
      forceWithLease = deny === false ? 'allow' : 'deny';
    }
    return runUpdate({ ...o, prompter: undefined, yes: true, force, forceWithLease });
  }
  return updateNow(o);
}

async function updateNow(o: UpdateOptions): Promise<UpdateResult> {
  const root = repoRoot(o.cwd ?? process.cwd());
  const res: UpdateResult = {
    root,
    changes: [],
    changesByVersion: [],
    overrides: [],
    removed: [],
    cleanup: [],
    handEdited: [],
  };
  const pinPath = join(root, '.agents/harness/install.yaml');
  if (!existsSync(pinPath))
    return {
      ...res,
      refused: 'reins is not installed here — use `reins install` or `reins migrate`',
    };
  const pin = parse(readFileSync(pinPath, 'utf8')) as {
    version: string;
    cli?: string;
    mode?: 'manual' | 'auto';
  };
  const up = packageHarness();
  res.from = pin.version;
  res.to = harnessVersion(up);
  res.cliFrom = pin.cli ? String(pin.cli) : 'none';
  res.cliTo = packageVersion();
  const cl = join(up, 'CHANGELOG.md');
  if (existsSync(cl) && newer(res.to, res.from)) {
    res.changesByVersion = changesByVersion(readFileSync(cl, 'utf8'), res.from, res.to);
    res.changes = res.changesByVersion.flatMap((g) => g.items);
  }
  const agents = join(root, 'AGENTS.md');
  if (existsSync(agents)) res.overrides = [...overrides(readFileSync(agents, 'utf8'))];

  // bindings version 1 → 2 (design §7): the converted file stays single until the user switches
  const team = readTeam(root);
  const pending: { path: string; content: string }[] = [];
  if (team.v1) {
    const { doc, notes } = convertV1(team.v1);
    res.converted = notes;
    if (!o.dryRun) writeBindings(root, doc, 'project');
    else pending.push({ path: '.agents/harness/bindings.yaml', content: stringify(doc) });
  }
  // 0.3 → 0.4 (design §7): retired skills, bindings, gates schema; the blocks and the note follow in install
  const reset = planReset(root, String(pin.version), !!o.force);
  if (reset) {
    if (o.dryRun) pending.push(...reset.writes);
    res.reset = [...reset.lines];
    if (reset.kept.length) {
      res.keptSkills = reset.kept;
      res.handEdited.push(...reset.kept);
    }
  }
  // 0.x pieces
  const legacy = planLegacy(root);
  res.removed.push(...legacy.deletes, ...legacy.writes.map((w) => `~ ${w.path}`), ...legacy.notes);
  for (const x of LEGACY_LOCTX)
    if (existsSync(join(root, '.loctx', x))) res.cleanup.push(`.loctx/${x}`);
  // 0.x gate logs sat directly in .loctx/reports/; 0.3 keeps them in reports/<version>/
  const reports = join(root, '.loctx/reports');
  if (existsSync(reports))
    for (const n of readdirSync(reports))
      if (statSync(join(reports, n)).isFile()) res.cleanup.push(`.loctx/reports/${n}`);
  // the 0.x personal layer (detected vendors, role overrides) has no meaning in version 2
  const local = join(root, '.loctx/bindings.local.yaml');
  if (existsSync(local) && /^schema: reins\/bindings-local@1$/m.test(readFileSync(local, 'utf8')))
    res.cleanup.push('.loctx/bindings.local.yaml');
  if (!o.dryRun) {
    if (legacy.agentsPrevious !== undefined) {
      mkdirSync(join(root, '.agents'), { recursive: true });
      writeFileSync(join(root, '.agents/AGENTS.previous.md'), legacy.agentsPrevious);
    }
    for (const w of legacy.writes) writeFileSync(join(root, w.path), w.content);
    for (const d of legacy.deletes) rmSync(join(root, d), { recursive: true, force: true });
    for (const w of reset?.writes ?? []) writeFileSync(join(root, w.path), w.content);
    for (const d of reset?.deletes ?? []) rmSync(join(root, d), { recursive: true, force: true });
    if (o.yes && res.cleanup.length) {
      for (const d of res.cleanup) rmSync(join(root, d), { recursive: true, force: true });
      res.cleaned = true;
    }
  }

  res.install = await runInstall({
    forceWithLease: o.forceWithLease,
    mode: pin.mode ?? 'auto',
    asker: defaultsAsker,
    cwd: root,
    dryRun: o.dryRun,
    now: o.now,
    detectVendors: o.detectVendors,
    retire: true,
    force: o.force,
    pending,
    pendingDeletes: o.dryRun ? [...legacy.deletes, ...(reset?.deletes ?? [])] : [],
    tidy: beforeGuide(pin.version),
    ...(reset ? { resetNote: resetNote(reset.profile) } : {}),
  });
  res.handEdited.push(
    ...(res.install.generated?.refused ?? [])
      .filter((r) => r.why.startsWith('edited by hand'))
      .map((r) => r.path),
  );
  if (reset && res.install.notes.some((n) => n.startsWith('AGENTS.md has a reins:reset note')))
    res.reset?.push(
      '~ AGENTS.md: the 0.3 blocks replaced (delegation first); a reins:reset note leaves the to-do for the `onboard` skill',
    );
  if (res.reset?.length)
    res.reset.push(
      '• .agents/intent/, .agents/audit/, .agents/knowledge/ and .loctx/ are left as they were: a spec in progress can be continued',
    );
  if (reset && !o.dryRun)
    // the generator took the copies' files; the folders they leave empty go too
    for (const d of reset.deletes) {
      const copy = join(root, '.claude/skills', d.slice('.agents/skills/'.length));
      if (existsSync(copy) && listFiles(copy).length === 0)
        rmSync(copy, { recursive: true, force: true });
    }
  return res;
}

/**
 * What the install step said that someone running `update` has to see (design §6): a hooks block that was
 * rewritten and what it held, the hook line to add where reins does not add it, a generated file left
 * alone for another reason than a hand edit (those have a line of their own), and an AGENTS.md block not
 * placed. The rest of the install
 * notes (onboarding, the first conversation) is for `install`.
 */
export function updateNotes(r: UpdateResult): string[] {
  return (r.install?.notes ?? []).filter(
    (n) =>
      n.startsWith('.husky/') ||
      n.startsWith('hook proposal') ||
      n.startsWith('no hook tool found') ||
      (n.startsWith('left alone ') && !n.includes(': edited by hand')) ||
      // a block the project's own section stands in for (croffle's `## Layout`, found applying 0.4)
      n.startsWith('AGENTS.md block ') ||
      // the personal force-with-lease line and its migration from the team file (024 S-26a, review 6)
      n.startsWith('force push with lease') ||
      n.startsWith('.claude/settings.local.json'),
  );
}

/** The report `reins update` prints; with `dry` it is the plan shown before the confirmation. */
export function formatUpdate(r: UpdateResult, dry: boolean): string {
  const out: string[] = [];
  const a = r.install?.applied;
  out.push(
    `reins update — cli ${r.cliFrom === 'none' ? 'none' : `v${r.cliFrom}`} → v${r.cliTo}, harness v${r.from} → v${r.to}${dry ? ' (dry run)' : ''}`,
  );
  for (const g of r.changesByVersion) {
    out.push(`  ${g.version}`);
    for (const c of g.items) out.push(`    · ${c}`);
  }
  if (r.converted) {
    out.push(`bindings: ${dry ? 'would convert' : 'converted'} version 1 → 2`);
    for (const n of r.converted) out.push(`  · ${n}`);
  }
  if (r.removed.length) {
    out.push(`0.x: ${dry ? 'would take out' : 'took out'}`);
    for (const p of r.removed) out.push(`  - ${p}`);
  }
  if (r.reset?.length) {
    out.push(`0.3 → 0.4: ${dry ? 'would change' : 'changed'}`);
    for (const l of r.reset) out.push(`  ${l}`);
  }
  if (r.cleanup.length)
    out.push(
      `.loctx 0.x working files (${dry ? 'deleted on confirmation' : r.cleaned ? 'deleted' : 'listed; --yes deletes them'}): ${r.cleanup.join(', ')}`,
    );
  if (
    a &&
    a.created.length + a.changed.length + a.removed.length === 0 &&
    !r.removed.length &&
    !r.reset?.length
  )
    out.push('already up to date');
  else if (a) {
    out.push(
      `${dry ? 'would write' : 'wrote'}: ${a.created.length} new, ${a.changed.length} changed${a.removed.length ? `, ${a.removed.length} removed` : ''}`,
    );
    for (const p of a.created) out.push(`  + ${p}`);
    for (const p of a.changed) out.push(`  ~ ${p}`);
    for (const p of a.removed) out.push(`  - ${p}`);
  }
  for (const n of r.overrides)
    out.push(
      `• block "${n}" is overridden by the project — compare it with the new upstream block`,
    );
  for (const p of r.handEdited)
    out.push(
      r.keptSkills?.includes(p)
        ? `• ${p} was edited by hand — kept, though 0.4 no longer ships it; run with --force to delete it`
        : `• ${p} was edited by hand — not overwritten; run with --force to overwrite it`,
    );
  for (const n of updateNotes(r)) out.push(`• ${n}`);
  return `${out.join('\n')}\n`;
}
