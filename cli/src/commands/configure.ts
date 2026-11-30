import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, isSeq, parse, parseDocument, type Document } from 'yaml';
import {
  discoverGates,
  vendorOf,
  vendors,
  type Areas,
  type SubdirGate,
  type Vendor,
} from '../lib/detect.js';
import {
  actionsOf,
  gateStatus,
  reportLines,
  type FileGate,
  type GateAction,
  type StatusRow,
} from '../lib/gate-refresh.js';
import {
  GROUP_ROLES,
  GROUPS,
  effectiveBindings,
  fallbackProblems,
  readLocalBindings,
  readTeam,
  resolveRoles,
  validateBindings,
  writeBindings,
  type Binding,
  type BindingsV2,
  type Group,
  type ResolvedRole,
} from '../lib/bindings.js';
import { modeChangedNote, placeNote, renderBlocks } from '../lib/agents-md.js';
import { applyBlocks } from '../lib/blocks.js';
import { generateVendorFiles } from '../lib/generate.js';
import { repoRoot } from '../lib/git.js';
import { writeGenerated, type GenWriteResult } from '../lib/vendor-write.js';
import { packageHarness } from '../lib/upstream.js';
import { syncLocalDelegation } from '../lib/local-delegation.js';
import { applyProfile, profileOf, type Profile } from '../lib/profile.js';

export type Scope = 'local' | 'project';

export interface ConfigureBindingsOptions {
  cwd?: string;
  /** `target=model` or `target=vendor:model`; target is `<group>` or `<group>.<role>` */
  set?: string[];
  /** `<group>=m1,m2` — several models (pl and advisor) */
  models?: string[];
  /** switch these groups off (the PM does their work) */
  off?: string[];
  /** `<group>=model`, `<group>.<role>=model`, or `=none` to clear — what to call when that model cannot be called */
  fallback?: string[];
  mode?: 'single' | 'multi';
  /** light | full (design §2): the team's, so never with `local` */
  profile?: Profile;
  /** `<tool>=on|off` — which agent tools are used */
  tools?: string[];
  /** re-detect the agent tools and record what is on PATH */
  detect?: boolean;
  /** write the personal override `.loctx/bindings.local.yaml` (no regeneration) */
  local?: boolean;
  /** only report the effective table */
  show?: boolean;
  detectVendors?: () => Vendor[];
}

export interface ConfigureResult {
  refused?: string;
  /** 1 = a bad name (nothing written), 2 = cannot run */
  code?: 1 | 2;
  changed: string[];
  /** the effective settings after the call (team + personal override) */
  doc?: BindingsV2;
  roles: ResolvedRole[];
  generated?: GenWriteResult;
  /** the mode changed: AGENTS.md got a mode-changed note (spec ST-5) */
  modeChanged?: boolean;
  /** `.loctx/delegation.local.md` was written or removed (spec 020 S-1) */
  localDelegation?: 'written' | 'removed';
  /** the profile changed: the files it adds or removes under `.agents/` */
  profileFiles?: { written: string[]; removed: string[] };
}

/**
 * The generated files of one `config` call as report lines: `+` a path that did not exist before the call,
 * `~` one that was rewritten, `-` one removed, and what was left alone and why.
 */
export function formatGenerated(g: GenWriteResult): string[] {
  return [
    ...g.written.map((p) => `  ${g.created.includes(p) ? '+' : '~'} ${p}`),
    ...g.removed.map((p) => `  - ${p}`),
    ...g.refused.map((x) => `• left alone ${x.path}: ${x.why}`),
  ];
}

/** A model given alone, or `vendor:model`. */
export function parseBinding(v: string): Binding | null {
  const s = v.trim();
  if (!s) return null;
  const i = s.indexOf(':');
  if (i < 0) return { vendor: vendorOf(s), model: s };
  // `vendor:` or `:model` names no model: the personal file is not schema-checked, so refuse it here
  const vendor = s.slice(0, i).trim();
  const model = s.slice(i + 1).trim();
  return vendor && model ? { vendor, model } : null;
}

/** Rewrite AGENTS.md's managed blocks for these settings (design §5); a mode change adds the light mode-changed note (ST-5). */
export function refreshAgents(root: string, doc: BindingsV2, modeFrom?: string): boolean {
  const ap = join(root, 'AGENTS.md');
  if (!existsSync(ap)) return false;
  const before = readFileSync(ap, 'utf8');
  const pin = join(root, '.agents/harness/install.yaml');
  const language = existsSync(pin)
    ? String((parse(readFileSync(pin, 'utf8')) as { language?: string } | null)?.language ?? 'ko')
    : 'ko';
  let text = applyBlocks(before, renderBlocks(packageHarness(), doc, language)).text;
  if (modeFrom !== undefined) {
    // a pending note from an earlier switch is replaced by one that names the latest change
    text = text.replace(
      /<!-- reins:mode-changed (?:pending|done) -->\n(?:> \*\*Mode changed from [^\n]*\n)?\n?/,
      '',
    );
    text = placeNote(text, modeChangedNote(modeFrom, doc.mode ?? 'single'), 'mode-changed');
  }
  if (text !== before) writeFileSync(ap, text);
  return text !== before;
}

const refuseBindings = (why: string): ConfigureResult => ({
  refused: why,
  code: 1,
  changed: [],
  roles: [],
});
const groupOf = (name: string): Group | null =>
  (GROUPS as string[]).includes(name) ? (name as Group) : null;

/** `reins config bindings` (design §9): the flag form of the models-and-roles screen. */
export async function configureBindings(o: ConfigureBindingsOptions): Promise<ConfigureResult> {
  const root = repoRoot(o.cwd ?? process.cwd());
  const team = readTeam(root);
  if (!team.doc)
    return {
      refused: team.v1
        ? 'bindings.yaml is version 1 — run `reins update` to convert it'
        : 'no bindings.yaml — run `reins install` first',
      code: 2,
      changed: [],
      roles: [],
    };
  const effective = () => effectiveBindings(root)!;
  if (o.show) {
    const doc = effective();
    return { changed: [], doc, roles: resolveRoles(doc) };
  }
  const base: Partial<BindingsV2> = o.local
    ? (readLocalBindings(root) ?? {})
    : structuredClone(team.doc);
  const next: Partial<BindingsV2> = structuredClone(base);
  const changed: string[] = [];

  for (const pair of o.set ?? []) {
    const eq = pair.indexOf('=');
    const target = pair.slice(0, eq).trim();
    const b = eq > 0 ? parseBinding(pair.slice(eq + 1)) : null;
    if (!target || !b) return refuseBindings(`"${pair}" is not target=model`);
    if (target === 'default')
      return refuseBindings(
        'the PM is the model in the conversation — there is nothing to set; assign models to the groups that need another one',
      );
    const [g, role] = target.split('.');
    const group = groupOf(g ?? '');
    if (!group) return refuseBindings(`unknown group "${g}" — groups: ${GROUPS.join(', ')}`);
    const roles = GROUP_ROLES[group];
    next.groups = { ...next.groups };
    const spec = { ...next.groups[group] };
    if (role) {
      if (!roles.includes(role))
        return refuseBindings(
          `unknown role "${role}" in ${group} — roles: ${roles.join(', ') || group}`,
        );
      // a new model keeps the role's fallback; the check below refuses it when they are now the same
      const kept = spec.roles?.[role]?.fallback;
      spec.roles = { ...spec.roles, [role]: kept ? { ...b, fallback: kept } : b };
    } else {
      delete spec.models;
      spec.vendor = b.vendor;
      spec.model = b.model;
    }
    next.groups[group] = spec;
    changed.push(target);
  }
  for (const pair of o.models ?? []) {
    const eq = pair.indexOf('=');
    const group = groupOf(pair.slice(0, eq).trim());
    if (!group || (group !== 'pl' && group !== 'advisor'))
      return refuseBindings(`"${pair}": several models are for pl and advisor only`);
    const list = pair
      .slice(eq + 1)
      .split(',')
      .map(parseBinding)
      .filter((x): x is Binding => x !== null);
    if (!list.length) return refuseBindings(`"${pair}" names no model`);
    next.groups = { ...next.groups };
    const { vendor: _v, model: _m, ...rest } = next.groups[group] ?? {};
    next.groups[group] = { ...rest, models: list };
    changed.push(group);
  }
  for (const name of o.off ?? []) {
    const group = groupOf(name);
    if (!group) return refuseBindings(`unknown group "${name}" — groups: ${GROUPS.join(', ')}`);
    next.groups = { ...next.groups };
    if (o.local) {
      // an empty group in the personal file switches the team's off for this person (mergeLocal, 023 S-20)
      if (JSON.stringify(next.groups[group]) !== '{}') {
        next.groups[group] = {};
        changed.push(group);
      }
    } else if (next.groups[group]) {
      delete next.groups[group];
      changed.push(group);
    }
  }
  // fallbacks last, so they are checked against the models this same call set
  for (const pair of o.fallback ?? []) {
    const eq = pair.indexOf('=');
    const target = pair.slice(0, eq).trim();
    const value = eq > 0 ? pair.slice(eq + 1).trim() : '';
    const b = value === 'none' ? null : parseBinding(value);
    if (!target || (!b && value !== 'none'))
      return refuseBindings(`"${pair}" is not target=model|none`);
    const [g, role] = target.split('.');
    const group = groupOf(g ?? '');
    if (!group) return refuseBindings(`unknown group "${g}" — groups: ${GROUPS.join(', ')}`);
    const where = o.local ? 'your personal file' : 'bindings.yaml';
    next.groups = { ...next.groups };
    const spec = { ...next.groups[group] };
    if (role) {
      if (!GROUP_ROLES[group].includes(role))
        return refuseBindings(
          `unknown role "${role}" in ${group} — roles: ${GROUP_ROLES[group].join(', ') || group}`,
        );
      const own = spec.roles?.[role];
      if (!own)
        return b
          ? refuseBindings(
              `${group}.${role} has no model of its own in ${where} — set it with --set ${group}.${role}=<model>, or give the group a fallback`,
            )
          : refuseBindings(`${group}.${role} has no fallback to clear in ${where}`);
      if (!b && !own.fallback)
        return refuseBindings(`${group}.${role} has no fallback to clear in ${where}`);
      const { fallback: _old, ...rest } = own;
      spec.roles = { ...spec.roles, [role]: b ? { ...rest, fallback: b } : rest };
    } else {
      if (b && !spec.vendor && !spec.models?.length)
        return refuseBindings(
          `${group} has no model in ${where} — set it with --set ${group}=<model> first (a fallback goes with the model beside it)`,
        );
      // clearing what is not there must not write an empty group: in the personal file `{}` switches
      // the team's group off for that person
      if (!b && !spec.fallback)
        return refuseBindings(`${group} has no fallback to clear in ${where}`);
      if (b) spec.fallback = b;
      else delete spec.fallback;
    }
    next.groups[group] = spec;
    changed.push(`${target} fallback`);
  }
  const wrong = fallbackProblems(next);
  if (wrong.length) return refuseBindings(wrong.join('; '));
  if (o.mode && next.mode !== o.mode) {
    next.mode = o.mode;
    changed.push('mode');
  }
  if (o.profile) {
    if (o.local)
      return refuseBindings(
        'the profile is the team’s: it decides which files are committed — set it without --local',
      );
    if (next.profile !== o.profile) {
      next.profile = o.profile;
      changed.push('profile');
    }
  }
  if (o.detect || o.tools?.length) {
    const vs = (o.detectVendors ?? vendors)();
    next.tools = { ...next.tools };
    if (o.detect)
      for (const v of vs)
        next.tools[v.name] = {
          ...next.tools[v.name],
          cli: v.cli,
          use: next.tools[v.name]?.use ?? v.detected,
        };
    for (const pair of o.tools ?? []) {
      const [name, state] = pair.split('=').map((s) => s.trim());
      if (!name || (state !== 'on' && state !== 'off'))
        return refuseBindings(`"${pair}" is not tool=on|off`);
      const cli = vs.find((v) => v.name === name)?.cli ?? next.tools[name]?.cli ?? name;
      next.tools[name] = { ...next.tools[name], cli, use: state === 'on' };
    }
    changed.push('tools');
  }

  const problems = o.local ? [] : validateBindings({ ...next, schema: 'reins/bindings@2' });
  if (problems.length)
    return refuseBindings(`the result would not be valid: ${problems.join('; ')}`);
  const wrote = JSON.stringify(next) !== JSON.stringify(base);
  // a file from an earlier reins may still name a PM model; it goes when the file is written (design §5)
  if (wrote && next.default) {
    delete next.default;
    changed.push('default removed (the PM is the model in the conversation)');
  }
  // 0.3's audit switch is read but no longer used (design §5): it goes when the file is written
  if (wrote && next.audit) {
    delete next.audit;
    changed.push('audit removed (the audit is optional and started by a person)');
  }
  if (!wrote) {
    const doc = effective();
    return { changed: [], doc, roles: resolveRoles(doc) };
  }
  writeBindings(root, next, o.local ? 'local' : 'project');
  const doc = effective();
  const local = syncLocalDelegation(root);
  if (o.local) return { changed, doc, roles: resolveRoles(doc), localDelegation: local };
  const teamNow = readTeam(root).doc!;
  const from = team.doc.mode ?? 'single';
  const modeChanged = from !== (teamNow.mode ?? 'single');
  // a profile change adds or removes the role files and references before the generated copies follow
  const profileFiles =
    profileOf(teamNow) !== profileOf(team.doc) ? applyProfile(root, profileOf(teamNow)) : undefined;
  const generated = writeGenerated(root, generateVendorFiles(root), false);
  refreshAgents(root, teamNow, modeChanged ? from : undefined);
  return {
    changed,
    doc,
    roles: resolveRoles(doc),
    generated,
    modeChanged: modeChanged || undefined,
    localDelegation: local,
    ...(profileFiles ? { profileFiles } : {}),
  };
}

export interface ConfigureGatesOptions {
  cwd?: string;
  /** names of proposals to append to gates.yaml */
  add?: string[];
  /** run the discovery of installation again and report how gates.yaml differs from it */
  refresh?: boolean;
  /**
   * with `refresh`: rows to act on, by the name the report shows (024 S-13) — a candidate is added, a gate
   * with another command found gets it, any other gate is removed; `remove:<name>` removes a gate whatever
   * its state; `all` adds every candidate not applied, and never removes or replaces.
   */
  apply?: string[];
  /** `<name>=<glob,…>`: define or redefine an area (spec 025 R-5); `<name>=` removes an area no gate names */
  defineArea?: string[];
  /** `<gate>=<area,…>`: the areas a gate runs for; `<gate>=` takes them away, and it always runs */
  area?: string[];
  /** `<gate>=<stage,…>`: the stages a gate runs at; `<gate>=` takes them away, and it runs at every stage */
  on?: string[];
}

export interface ConfigureGatesResult {
  /** 2: cannot run; 1: an unknown name (file untouched) */
  refused?: string;
  code?: 1 | 2;
  /** proposals not yet in gates.yaml */
  available: SubdirGate[];
  added: string[];
  /** `refresh`: every row, before applying (024 S-11) */
  rows?: StatusRow[];
  /** `refresh`: what was applied, as `<action> <name>` */
  applied?: string[];
  /** `--define-area`, `--area`, `--on`: what was set, as `<key> <name>: <values>` */
  set?: string[];
}

const GATES = '.agents/harness/gates.yaml';

/** A list key of gates.yaml (`areas`, `on`, an area's globs): one value is a list of one, none is empty. */
const list = (v: unknown): string[] =>
  v === null || v === undefined ? [] : Array.isArray(v) ? v.map(String) : [String(v)];

/** The gates of a `gates.yaml` document, in its order (gates missing from `order` follow). */
export function fileGates(text: string): FileGate[] {
  type Raw = {
    cmd?: string;
    from?: string;
    optional?: boolean;
    areas?: unknown;
    on?: unknown;
  } | null;
  const g = parse(text) as { gates?: Record<string, Raw>; order?: string[] } | null;
  const gates = g?.gates ?? {};
  const names = [...new Set([...(g?.order ?? []), ...Object.keys(gates)])];
  return names
    .filter((n) => gates[n]?.cmd)
    .map((n) => {
      const x = gates[n]!;
      const areas = list(x.areas);
      const on = list(x.on);
      return {
        name: n,
        cmd: x.cmd!,
        ...(x.from ? { from: x.from } : {}),
        ...(x.optional ? { optional: true } : {}),
        ...(areas.length ? { areas } : {}),
        ...(on.length ? { on } : {}),
      };
    });
}

/** The areas a `gates.yaml` document defines (spec 025 D-2), name → globs. */
export function fileAreas(text: string): Areas {
  const a = (parse(text) as { areas?: Record<string, unknown> | null } | null)?.areas ?? {};
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, list(v)]));
}

/** An area name the gate script reads (spec 025 D-2). */
const AREA_NAME = /^[\w.-]+$/;

/**
 * Define an area in the document: the top-level `areas:` map is made after `schema` when there is none,
 * and a schema 1 file becomes schema 2, since it now uses its keys (spec 025 D-2).
 */
function defineArea(doc: Document, name: string, globs: string[]): void {
  const top = doc.contents;
  if (isMap(top) && !top.has('areas')) {
    const at = top.items.findIndex((p) => isScalar(p.key) && p.key.value === 'schema');
    top.items.splice(at + 1, 0, doc.createPair('areas', doc.createNode({})));
  }
  blockStyle(doc, 'areas');
  doc.setIn(['areas', name], doc.createNode(globs));
  if (doc.get('schema') === 'reins/gates@1') doc.set('schema', 'reins/gates@2');
}

/** Set a list key of a gate (`areas`, `on`); an empty list takes the key away. */
function setGateList(doc: Document, gate: string, key: 'areas' | 'on', values: string[]): void {
  if (values.length) {
    doc.setIn(['gates', gate, key], doc.createNode(values));
    if (key === 'areas' && doc.get('schema') === 'reins/gates@1')
      doc.set('schema', 'reins/gates@2');
  } else doc.deleteIn(['gates', gate, key]);
}

/**
 * A top-level collection that grows is written in block style: the gate script reads no flow style, and
 * install writes the empty ones as `gates: {}` and `order: []` (spec 025 D-2).
 */
function blockStyle(doc: Document, key: string): void {
  const node = doc.get(key, true);
  if ((isMap(node) || isSeq(node)) && node.flow) node.flow = false;
}

/** A gate added with the area of where it was found brings that area's definition when the file has none. */
function addGate(
  doc: Document,
  defs: Areas,
  g: { name: string; cmd: string; from?: string; optional?: boolean; areas?: string[] },
): void {
  for (const a of g.areas ?? []) if (!doc.hasIn(['areas', a])) defineArea(doc, a, defs[a] ?? []);
  blockStyle(doc, 'gates');
  doc.setIn(
    ['gates', g.name],
    doc.createNode({
      cmd: g.cmd,
      ...(g.from ? { from: g.from } : {}),
      ...(g.optional ? { optional: true } : {}),
      ...(g.areas?.length ? { areas: g.areas } : {}),
    }),
  );
}

/** `<name>=<a,b,…>` → the name and the list; null when there is no `=` or no name. */
const assignment = (s: string): { name: string; values: string[] } | null => {
  const i = s.indexOf('=');
  if (i <= 0) return null;
  return {
    name: s.slice(0, i).trim(),
    values: s
      .slice(i + 1)
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  };
};

/** A refused `--define-area`, `--area` or `--on`: nothing is written. */
const refuse = (why: string): ConfigureGatesResult => ({
  refused: why,
  code: 1,
  available: [],
  added: [],
  set: [],
});

/** Every `<name>=<a,b,…>` of a flag, or the message for the first one without `=`. */
function assignments(
  xs: string[] | undefined,
  flag: string,
): { name: string; values: string[] }[] | string {
  const out: { name: string; values: string[] }[] = [];
  for (const x of xs ?? []) {
    const a = assignment(x);
    if (!a) return `${flag} ${x}: write <name>=<value,…>`;
    out.push(a);
  }
  return out;
}

/**
 * `config gates --define-area`, `--area`, `--on` (spec 025 R-5): set areas and stages without a screen.
 * Every assignment is checked first; one that cannot be applied refuses the whole call and writes nothing.
 */
function setGateKeys(root: string, o: ConfigureGatesOptions): ConfigureGatesResult {
  const path = join(root, GATES);
  const doc = parseDocument(readFileSync(path, 'utf8'));
  const gates = new Set(fileGates(doc.toString()).map((g) => g.name));
  const defs = assignments(o.defineArea, '--define-area');
  const areas = assignments(o.area, '--area');
  const ons = assignments(o.on, '--on');
  for (const x of [defs, areas, ons]) if (typeof x === 'string') return refuse(x);
  const [d, a, n] = [defs, areas, ons] as { name: string; values: string[] }[][];
  const set: string[] = [];
  for (const x of d!) {
    if (!AREA_NAME.test(x.name))
      return refuse(`${x.name}: an area name is letters, digits, _, . and -`);
    if (x.values.length) defineArea(doc, x.name, x.values);
    else doc.deleteIn(['areas', x.name]);
    set.push(`area ${x.name}: ${x.values.join(', ') || 'removed'}`);
  }
  const defined = new Set(Object.keys(fileAreas(doc.toString())));
  for (const x of [...a!, ...n!])
    if (!gates.has(x.name))
      return refuse(`no gate ${x.name} — gates: ${[...gates].join(', ') || 'none'}`);
  for (const x of a!) {
    const missing = x.values.filter((v) => !defined.has(v));
    if (missing.length)
      return refuse(
        `${x.name}: no area ${missing.join(', ')} — define it with --define-area <name>=<glob,…> (areas: ${[...defined].join(', ') || 'none'})`,
      );
    setGateList(doc, x.name, 'areas', x.values);
    set.push(`areas of ${x.name}: ${x.values.join(', ') || 'none — always runs'}`);
  }
  for (const x of n!) {
    setGateList(doc, x.name, 'on', x.values);
    set.push(`on of ${x.name}: ${x.values.join(', ') || 'every stage'}`);
  }
  // an area a gate still names cannot go
  const named = new Set(fileGates(doc.toString()).flatMap((g) => g.areas ?? []));
  for (const x of d!)
    if (!x.values.length && named.has(x.name))
      return refuse(`the area ${x.name} is named by a gate — take it off the gate first (--area)`);
  const top = doc.get('areas');
  if (isMap(top) && top.items.length === 0) doc.delete('areas');
  if (set.length) writeFileSync(path, doc.toString({ lineWidth: 0 }));
  return { available: [], added: [], set };
}

/**
 * Put a gate that was just added to `gates` at the end of `order`. A file without `order` runs its gates
 * in the order they are written, so the list starts from those — never from the new gate alone.
 */
function appendOrder(doc: Document, name: string): void {
  if (isSeq(doc.get('order'))) {
    blockStyle(doc, 'order');
    doc.addIn(['order'], name);
    return;
  }
  const gates = (doc.toJS() as { gates?: Record<string, unknown> } | null)?.gates ?? {};
  doc.set('order', doc.createNode([...Object.keys(gates).filter((n) => n !== name), name]));
}

/** The refresh rows of gates.yaml against the discovery (024 S-11), or null without gates.yaml. */
export function gateRows(root: string): StatusRow[] | null {
  const path = join(root, GATES);
  if (!existsSync(path)) return null;
  const found = discoverGates(root);
  return gateStatus(root, fileGates(readFileSync(path, 'utf8')), found.candidates, found.areas);
}

/** Where a refresh leaves its rows for the agent who applies the user's picks (024 S-12). */
export const REFRESH_LIST = '.loctx/gates-refresh.md';

/** Write the rows to `.loctx/gates-refresh.md`, replacing the last list (024 S-12). */
export function writeRefreshList(root: string, rows: StatusRow[]): void {
  const text = readFileSync(join(root, GATES), 'utf8');
  const body = [
    '# gates refresh',
    '',
    `- made: ${new Date().toISOString()}`,
    `- gates.yaml: sha256 ${createHash('sha256').update(text).digest('hex').slice(0, 16)}`,
    '- The user picks from this list; an agent applies the picks to `.agents/harness/gates.yaml` in a commit of its own. The agent does not run reins.',
    '- Removal candidates come first: look at what to take out before what to add. A gate without areas always runs.',
    '',
    ...reportLines(rows).map((l) => (l === '' ? '' : l.endsWith(':') ? `## ${l}` : `- ${l}`)),
    '',
  ].join('\n');
  mkdirSync(join(root, '.loctx'), { recursive: true });
  writeFileSync(join(root, REFRESH_LIST), body);
}

/** The action a name passed to `--apply` asks for, or null when no row has it (024 S-13). */
function actionFor(
  rows: StatusRow[],
  asked: string,
): { action: GateAction; row: StatusRow } | null {
  const [verb, name] = asked.includes(':')
    ? (asked.split(/:(.*)/s) as [string, string])
    : ['', asked];
  const row = rows.find((r) => r.name === name);
  if (!row) return null;
  const can = actionsOf(row);
  if (verb === '') return { action: can[0]!, row };
  return (can as string[]).includes(verb) ? { action: verb as GateAction, row } : null;
}

/**
 * `reins config gates` (design §9). `--add <name>…` appends offered candidates. `--refresh` runs the discovery
 * again, writes every gate and candidate with its state to `.loctx/gates-refresh.md` (024 S-11, S-12) and, with
 * `--apply <name…|all|remove:name>`, adds, removes or replaces only what is named (S-13). Comments and other keys
 * stay; the gate script reads gates.yaml when it runs, so only gates.yaml changes (S-17).
 */
export function configureGates(o: ConfigureGatesOptions = {}): ConfigureGatesResult {
  const root = repoRoot(o.cwd ?? process.cwd());
  const path = join(root, GATES);
  if (!existsSync(path))
    return { refused: 'no gates.yaml — run reins install', code: 2, available: [], added: [] };
  if (o.defineArea?.length || o.area?.length || o.on?.length) return setGateKeys(root, o);
  const doc = parseDocument(readFileSync(path, 'utf8'));
  const have = new Set<string>(
    Object.keys((doc.toJS() as { gates?: Record<string, unknown> } | null)?.gates ?? {}),
  );
  const found = discoverGates(root);
  const available = found.proposals.filter((g) => !have.has(g.name));
  if (o.refresh || o.apply) {
    const rows = gateRows(root) ?? [];
    writeRefreshList(root, rows);
    // every name is checked, `all` beside others too: one unknown name refuses the whole call
    const asked = [...new Set(o.apply ?? [])];
    const unknown = asked.filter((n) => n !== 'all' && !actionFor(rows, n));
    if (unknown.length)
      return {
        refused: `nothing to apply under: ${unknown.join(', ')} — names: ${rows.map((r) => r.name).join(', ') || 'none'}`,
        code: 1,
        available,
        added: [],
        rows,
        applied: [],
      };
    const picks: { action: GateAction; row: StatusRow }[] = asked.includes('all')
      ? rows
          .filter((r) => r.state === 'not applied')
          .map((row) => ({ action: 'add' as const, row }))
      : [];
    for (const n of asked.filter((x) => x !== 'all')) {
      const p = actionFor(rows, n)!;
      if (!picks.some((x) => x.row === p.row)) picks.push(p);
    }
    const applied: string[] = [];
    for (const { action, row } of picks) {
      if (action === 'remove') {
        doc.deleteIn(['gates', row.name]);
        // every occurrence: a name left in `order` without its gate would dangle
        const order = doc.get('order');
        if (isSeq(order))
          for (let i = order.items.length - 1; i >= 0; i--) {
            const x = order.items[i];
            if ((isScalar(x) ? x.value : x) === row.name) order.delete(i);
          }
      } else if (action === 'replace') {
        doc.setIn(['gates', row.name, 'cmd'], row.found!.cmd);
        doc.setIn(['gates', row.name, 'from'], row.found!.from);
      } else {
        addGate(doc, found.areas, row);
        appendOrder(doc, row.name);
      }
      applied.push(`${action} ${row.name}`);
    }
    // the gate script reads gates.yaml when it runs, so only the file changes (024 S-17)
    if (applied.length) writeFileSync(path, doc.toString({ lineWidth: 0 }));
    return { available, added: [], rows, applied };
  }
  const names = o.add ?? [];
  const unknown = names.filter((n) => !available.some((g) => g.name === n));
  if (unknown.length)
    return {
      refused: `no such proposal: ${unknown.join(', ')} — available: ${available.map((g) => g.name).join(', ') || 'none'}`,
      code: 1,
      available,
      added: [],
    };
  const added: string[] = [];
  for (const n of new Set(names)) {
    const g = available.find((x) => x.name === n)!;
    addGate(doc, found.areas, g);
    appendOrder(doc, g.name);
    added.push(g.name);
  }
  if (added.length) writeFileSync(path, doc.toString({ lineWidth: 0 }));
  return { available: available.filter((g) => !added.includes(g.name)), added };
}
