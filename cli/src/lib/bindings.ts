import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse, stringify } from 'yaml';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { packageHarness } from './upstream.js';

/**
 * Model assignment, version 2 (design §2-1, §5): which vendor's model does a group's or a role's work.
 * reins resolves it when `config` writes; nothing reads it while a project works.
 */
export interface Binding {
  vendor: string;
  model: string;
}

export type Group = 'pl' | 'planner' | 'implementer' | 'executor' | 'advisor' | 'auditor';

/** A role's own model, and the one to use when that model cannot be called (design §5). */
export interface RoleBinding extends Binding {
  fallback?: Binding;
}

export interface GroupSpec {
  vendor?: string;
  model?: string;
  /** pl and advisor only: several models. */
  models?: Binding[];
  roles?: Record<string, RoleBinding>;
  /**
   * The model to use when the group's model cannot be called. It goes with the group's model: a role with
   * a model of its own has its own fallback or none. reins resolves nothing at run time — `config` writes
   * the fallback's call line into the delegation table and the PM follows it.
   */
  fallback?: Binding;
}

export interface BindingsV2 {
  schema: 'reins/bindings@2';
  mode?: 'single' | 'multi';
  /** light (the default): skill bodies only; full: references, role files and `rs-*` agents (design §2) */
  profile?: 'light' | 'full';
  /**
   * No longer used (0.4, design §5): the audit is optional and started by a person. The key stays valid so a
   * file written by an earlier reins still loads; `config` drops it when it writes the file.
   */
  audit?: { required?: boolean };
  /**
   * No longer read (0.3.2, design §5): the PM is the model in the conversation. The key stays valid so a
   * file written by an earlier reins still loads; `config` drops it when it writes the file.
   */
  default?: Binding;
  tools?: Record<string, { cli?: string; use?: boolean }>;
  groups?: Partial<Record<Group, GroupSpec>>;
  /** personal settings only, read from `.loctx/bindings.local.yaml` (024 S-26a) */
  local?: { force_with_lease?: 'deny' | 'allow' };
}

/** The roles of each group (design §2-2). A group whose list is empty is one role of the same name. */
export const GROUP_ROLES: Record<Group, readonly string[]> = {
  pl: [
    'control',
    'plan-reviewer',
    'code-reviewer',
    'qa-plan-reviewer',
    'doc-reviewer',
    'retrospector',
    'discussion',
  ],
  planner: ['spec-writer', 'qa-designer'],
  implementer: ['code', 'qa', 'doc'],
  executor: ['tool-executor', 'researcher', 'qa-runner', 'deployer'],
  advisor: ['committee'],
  auditor: [],
};

export const GROUPS = Object.keys(GROUP_ROLES) as Group[];

/** Roles that use every model of their group rather than one (design §2-2). */
const ALL_MODELS = new Set(['pl/discussion', 'advisor/committee']);
const PL_REVIEWERS = new Set([
  'plan-reviewer',
  'code-reviewer',
  'qa-plan-reviewer',
  'doc-reviewer',
  'retrospector',
]);

export interface ResolvedRole {
  group: Group;
  role: string;
  /** false: the PM does this work. */
  on: boolean;
  /** One model, or several for discussion and the committee; empty when off. */
  models: Binding[];
  source: 'role' | 'group' | 'off';
  /** What to call when those cannot be called; it comes from where the models came from. */
  fallback?: Binding;
}

const pair = (b: Binding): Binding => ({ vendor: b.vendor, model: b.model });

/** The group's models in order: `models`, else the single `vendor`/`model`. */
function groupModels(spec: GroupSpec): Binding[] {
  if (spec.models?.length) return spec.models.map(pair);
  if (spec.vendor && spec.model) return [{ vendor: spec.vendor, model: spec.model }];
  return [];
}

/**
 * Every group's roles with the model(s) that do them. Single mode switches every group off, so the PM
 * does all the work; the auditor's model, if any, stays a recommendation (see `auditBinding`).
 */
export function resolveRoles(doc: BindingsV2): ResolvedRole[] {
  const multi = doc.mode === 'multi';
  const out: ResolvedRole[] = [];
  for (const group of GROUPS) {
    const spec = doc.groups?.[group];
    const roles = GROUP_ROLES[group].length ? GROUP_ROLES[group] : [group];
    const models = spec ? groupModels(spec) : [];
    for (const role of roles) {
      const own = spec?.roles?.[role];
      if (!multi || (!own && models.length === 0)) {
        out.push({ group, role, on: false, models: [], source: 'off' });
        continue;
      }
      if (own) {
        out.push({
          group,
          role,
          on: true,
          models: [pair(own)],
          source: 'role',
          ...(own.fallback ? { fallback: pair(own.fallback) } : {}),
        });
        continue;
      }
      let picked: Binding[];
      if (ALL_MODELS.has(`${group}/${role}`)) picked = models;
      else if (group === 'pl' && PL_REVIEWERS.has(role)) picked = [models[1] ?? models[0]!];
      else picked = [models[0]!];
      out.push({
        group,
        role,
        on: true,
        models: picked,
        source: 'group',
        ...(spec?.fallback ? { fallback: pair(spec.fallback) } : {}),
      });
    }
  }
  return out;
}

/**
 * The model an audit should run on: the auditor group's. Without one the audit is a fresh run of the PM's
 * own model — the model in the conversation, which no file names (design §3-3, §5).
 */
export function auditBinding(doc: BindingsV2): Binding | undefined {
  const a = doc.groups?.auditor;
  const own = a?.roles?.auditor;
  if (own) return pair(own);
  return a ? groupModels(a)[0] : undefined;
}

/** The fallback of the model `auditBinding` names, if the file gives one. */
export function auditFallback(doc: BindingsV2): Binding | undefined {
  const a = doc.groups?.auditor;
  const own = a?.roles?.auditor;
  if (own) return own.fallback ? pair(own.fallback) : undefined;
  return a && groupModels(a).length && a.fallback ? pair(a.fallback) : undefined;
}

const same = (a: Binding, b: Binding): boolean => a.vendor === b.vendor && a.model === b.model;

/**
 * What is wrong with the fallbacks of one file (team or personal), judged on that file alone: a fallback
 * needs a model beside it in the same place, and must be another model. A group with a fallback and no
 * model is refused here; written by hand into a personal file, `mergeLocal` adds it to the team's model (023 S-20).
 */
export function fallbackProblems(doc: Partial<BindingsV2>): string[] {
  const out: string[] = [];
  for (const [g, spec] of Object.entries(doc.groups ?? {})) {
    if (!spec) continue;
    const models = groupModels(spec);
    if (spec.fallback) {
      if (models.length === 0)
        out.push(`${g}: a fallback needs the group's model in the same file — set the model first`);
      else if (models.some((m) => same(m, spec.fallback!)))
        out.push(`${g}: the fallback is the group's own model (${spec.fallback.model})`);
    }
    for (const [r, b] of Object.entries(spec.roles ?? {}))
      if (b.fallback && same(b, b.fallback))
        out.push(`${g}.${r}: the fallback is the role's own model (${b.model})`);
  }
  return out;
}

/**
 * The local override wins per key: mode and each tool; a group wins only where it speaks (023 S-20). The
 * profile is the team's: it decides which files are committed, so a personal file does not change it.
 * `{}` switches the team's group off. A group model (`vendor`/`model` or `models`) replaces the team's group
 * model, its fallback and its role entries; each personal role replaces that role; a personal fallback
 * replaces the group's. `default` is read from neither.
 */
export function mergeLocal(team: BindingsV2, local: Partial<BindingsV2> | undefined): BindingsV2 {
  if (!local) return team;
  const out: BindingsV2 = { ...team, schema: 'reins/bindings@2' };
  delete out.default;
  if (local.mode) out.mode = local.mode;
  if (local.tools) out.tools = { ...team.tools, ...local.tools };
  if (local.groups) {
    const groups = { ...team.groups };
    for (const [g, mine] of Object.entries(local.groups) as [Group, GroupSpec | undefined][]) {
      if (!mine) continue;
      groups[g] = mergeGroup(team.groups?.[g], mine);
    }
    out.groups = groups;
  }
  return out;
}

function mergeGroup(theirs: GroupSpec | undefined, mine: GroupSpec): GroupSpec {
  if (!theirs || Object.keys(mine).length === 0) return mine;
  const speaksModel =
    (mine.vendor !== undefined && mine.model !== undefined) || !!mine.models?.length;
  const out: GroupSpec = speaksModel ? {} : { ...theirs };
  if (speaksModel) {
    if (mine.models?.length) out.models = mine.models;
    else {
      out.vendor = mine.vendor;
      out.model = mine.model;
    }
  }
  if (mine.roles) out.roles = { ...out.roles, ...mine.roles };
  if (mine.fallback) out.fallback = mine.fallback;
  return out;
}

let validator: ((d: unknown) => boolean) | undefined;
/** Problems of a version-2 file against `harness/schemas/bindings.schema.json`; empty when valid. */
export function validateBindings(doc: unknown): string[] {
  validator ??= new Ajv2020({ allErrors: true, strict: false }).compile(
    JSON.parse(
      readFileSync(join(packageHarness(), 'schemas/bindings.schema.json'), 'utf8'),
    ) as object,
  ) as (d: unknown) => boolean;
  if (validator(doc)) return [];
  const errs = (validator as unknown as { errors?: { instancePath: string; message?: string }[] })
    .errors;
  return (errs ?? []).map((e) => `${e.instancePath || '(root)'} ${e.message ?? 'invalid'}`);
}

/** Where each version-1 role goes in version 2 (design §7). `pm` has no place: the PM is the model in the conversation. */
export const V1_ROLE_MAP: Record<string, { group: Group; role?: string }> = {
  planner: { group: 'planner', role: 'spec-writer' },
  pl: { group: 'pl' },
  'code-review': { group: 'pl', role: 'code-reviewer' },
  implementer: { group: 'implementer' },
  'verify-tool': { group: 'executor', role: 'tool-executor' },
  'qa-run': { group: 'executor', role: 'qa-runner' },
  deploy: { group: 'executor', role: 'deployer' },
  lookup: { group: 'executor', role: 'researcher' },
  'qa-design': { group: 'planner', role: 'qa-designer' },
  docs: { group: 'implementer', role: 'doc' },
  advisor: { group: 'advisor' },
};

const DROPPED_V1_KEYS = ['escalation', 'limits'] as const;

/**
 * A version-1 `bindings.yaml` (`roles.<r>: {vendor, model, enabled, fallback, parallel}`, `vendors`)
 * as version 2. A role's `fallback` moves with its model; `parallel` has no place. The result is single mode; the converted groups take effect once the user switches to
 * multi with `config`. `notes` says what moved and what was dropped, for the user to confirm.
 */
export function convertV1(v1: Record<string, unknown>): { doc: BindingsV2; notes: string[] } {
  const notes: string[] = [];
  const doc: BindingsV2 = { schema: 'reins/bindings@2', mode: 'single' };
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  const roles = isObj(v1['roles']) ? v1['roles'] : {};
  const bindingOf = (v: unknown): Binding | null =>
    isObj(v) && typeof v['vendor'] === 'string' && typeof v['model'] === 'string'
      ? { vendor: v['vendor'], model: v['model'] }
      : null;
  // a version-1 fallback: `{vendor, model}`, or a model id alone (its vendor read from the id)
  const fallbackOf = (v: unknown): Binding | null => {
    if (typeof v !== 'string' || !v.trim()) return bindingOf(v);
    const m = v.trim();
    const vendor = m.startsWith('gpt')
      ? 'openai'
      : m.startsWith('gemini')
        ? 'google'
        : m.startsWith('cursor-')
          ? 'cursor'
          : 'claude';
    return { vendor, model: m };
  };
  if (roles['pm'] !== undefined)
    notes.push('role pm: not moved — the PM is the model in the conversation, no setting names it');
  for (const [name, raw] of Object.entries(roles)) {
    if (name === 'pm') continue;
    const target = V1_ROLE_MAP[name];
    if (!target) {
      notes.push(`role ${name}: no place in version 2, dropped`);
      continue;
    }
    if (isObj(raw) && raw['enabled'] === false) {
      notes.push(`role ${name}: was off, left off`);
      continue;
    }
    const b = bindingOf(raw);
    if (!b) continue;
    doc.groups ??= {};
    const spec = (doc.groups[target.group] ??= {});
    // the fallback moves with the model it belongs to (design §5); it is dropped when that model did not
    // become the group's, when it cannot be read, or when it is the model itself
    const fb = isObj(raw) && 'fallback' in raw ? fallbackOf(raw['fallback']) : null;
    const usable = fb && !(fb.vendor === b.vendor && fb.model === b.model) ? fb : null;
    let carried = false;
    if (target.role) {
      spec.roles ??= {};
      spec.roles[target.role] = usable ? { ...b, fallback: usable } : b;
      carried = !!usable;
    } else if (!spec.vendor) {
      spec.vendor = b.vendor;
      spec.model = b.model;
      if (usable) spec.fallback = usable;
      carried = !!usable;
    }
    const where = target.role ? `${target.group}.${target.role}` : target.group;
    notes.push(`role ${name} → ${where} (${b.vendor} ${b.model})`);
    if (isObj(raw) && 'fallback' in raw)
      notes.push(
        carried
          ? `role ${name}: fallback → ${where} (${usable!.vendor} ${usable!.model})`
          : `role ${name}: fallback dropped (${fb ? (usable ? 'its model is not the one kept' : 'same as the model') : 'not a model'})`,
      );
    if (isObj(raw) && 'parallel' in raw)
      notes.push(`role ${name}: parallel dropped (no run-time keys)`);
  }
  if (isObj(v1['vendors'])) {
    doc.tools = {};
    for (const [v, raw] of Object.entries(v1['vendors'])) {
      if (!isObj(raw)) continue;
      const t: { cli?: string; use?: boolean } = {};
      if (typeof raw['cli'] === 'string') t.cli = raw['cli'];
      if (typeof raw['available'] === 'boolean') t.use = raw['available'];
      doc.tools[v] = t;
    }
  }
  for (const k of DROPPED_V1_KEYS) if (k in v1) notes.push(`${k}: dropped (no run-time keys)`);
  if (doc.groups)
    notes.push(
      'mode: single — the groups above are kept for multi and unused until then; switch with `reins config`, or remove them with `reins config bindings --off <group>…`',
    );
  return { doc, notes };
}

/** The committed team file and the git-ignored personal override (design §5). */
export const TEAM_BINDINGS = '.agents/harness/bindings.yaml';
export const LOCAL_BINDINGS = '.loctx/bindings.local.yaml';

/** Agent tools reins knows how to detect and call (design §9 `config`). */
export const KNOWN_TOOLS: Record<string, string> = {
  claude: 'claude',
  openai: 'codex',
  google: 'agy',
  gemini: 'gemini',
  copilot: 'copilot',
  cursor: 'cursor-agent',
};

/** The team file as version 2, or `null` when absent; `v1` when an old file is there (update converts it). */
export function readTeam(root: string): { doc: BindingsV2 | null; v1?: Record<string, unknown> } {
  const p = join(root, TEAM_BINDINGS);
  if (!existsSync(p)) return { doc: null };
  const raw = parse(readFileSync(p, 'utf8')) as Record<string, unknown> | null;
  if (!raw || raw['schema'] !== 'reins/bindings@2') return { doc: null, v1: raw ?? {} };
  return { doc: raw as unknown as BindingsV2 };
}

/** The personal override, if any (same shape, any key may be missing). */
export function readLocalBindings(root: string): Partial<BindingsV2> | undefined {
  const p = join(root, LOCAL_BINDINGS);
  if (!existsSync(p)) return undefined;
  const raw = parse(readFileSync(p, 'utf8')) as Record<string, unknown> | null;
  return raw && raw['schema'] === 'reins/bindings@2' ? (raw as Partial<BindingsV2>) : undefined;
}

/** What applies to this user: the team file with the personal override on top. */
export function effectiveBindings(root: string): BindingsV2 | null {
  const team = readTeam(root).doc;
  return team ? mergeLocal(team, readLocalBindings(root)) : null;
}

const HEADER =
  '# reins model assignment (design §5) — the user changes it with `reins config`; nothing reads it while you work\n';

export function writeBindings(
  root: string,
  doc: Partial<BindingsV2>,
  scope: 'project' | 'local',
): void {
  const p = join(root, scope === 'project' ? TEAM_BINDINGS : LOCAL_BINDINGS);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, `${HEADER}${stringify({ ...doc, schema: 'reins/bindings@2' })}`);
}

/** A fresh file for install: single mode, the light profile unless asked, the detected tools. */
export function defaultBindings(
  tools: { name: string; cli: string; use: boolean }[],
  profile: 'light' | 'full' = 'light',
): BindingsV2 {
  return {
    schema: 'reins/bindings@2',
    mode: 'single',
    profile,
    tools: Object.fromEntries(tools.map((t) => [t.name, { cli: t.cli, use: t.use }])),
  };
}
