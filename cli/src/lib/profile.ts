import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { listFiles } from './fsx.js';
import { packageHarness, packageSkills } from './upstream.js';

/**
 * The two profiles of the harness (design §2, spec 025 R-8, D-5). `light` (the default) keeps only the skill
 * bodies; `full` adds each skill's `references/`, the role files `harness/roles/` and the `rs-*` agents.
 * Independent of the mode.
 */
export type Profile = 'light' | 'full';

export const PROFILES: readonly Profile[] = ['light', 'full'];

/** The profile a bindings file asks for: `full` only when it says so. */
export const profileOf = (doc: { profile?: string } | null | undefined): Profile =>
  doc?.profile === 'full' ? 'full' : 'light';

/** Whether an upstream harness file (relative to `harness/`) is installed under this profile. */
export const harnessInProfile = (file: string, profile: Profile): boolean =>
  profile === 'full' || !file.startsWith('roles/');

/** Whether a file of a skill (relative to the skill's folder) is installed under this profile. */
export const skillFileInProfile = (file: string, profile: Profile): boolean =>
  profile === 'full' || !file.startsWith('references/');

/** Skills that ship with the plugin only and are not installed into a project. */
export const PLUGIN_ONLY = new Set(['reins-setup', 'setup']);

/** The skills this package installs into a project. */
export function upstreamSkills(): string[] {
  const up = packageSkills();
  if (!existsSync(up)) return [];
  return readdirSync(up)
    .toSorted()
    .filter((n) => !PLUGIN_ONLY.has(n) && existsSync(join(up, n, 'SKILL.md')));
}

/**
 * What a profile leaves out that is installed now: the role files under `.agents/harness/roles/` and the
 * `references/` of the skills this package ships (a skill of the project's own is never touched).
 */
export function outOfProfile(root: string, profile: Profile): string[] {
  if (profile === 'full') return [];
  const out: string[] = [];
  const roles = join(root, '.agents/harness/roles');
  if (existsSync(roles)) for (const f of listFiles(roles)) out.push(`.agents/harness/roles/${f}`);
  for (const name of upstreamSkills()) {
    const refs = join(root, '.agents/skills', name, 'references');
    if (existsSync(refs))
      for (const f of listFiles(refs)) out.push(`.agents/skills/${name}/references/${f}`);
  }
  return out;
}

/** The files a profile adds on top of light, as they ship: the role files and the skills' `references/`. */
export function inFullOnly(): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  const up = packageHarness();
  if (existsSync(join(up, 'roles')))
    for (const f of listFiles(join(up, 'roles')))
      out.push({
        path: `.agents/harness/roles/${f}`,
        content: readFileSync(join(up, 'roles', f), 'utf8'),
      });
  for (const name of upstreamSkills()) {
    const refs = join(packageSkills(), name, 'references');
    if (existsSync(refs))
      for (const f of listFiles(refs))
        out.push({
          path: `.agents/skills/${name}/references/${f}`,
          content: readFileSync(join(refs, f), 'utf8'),
        });
  }
  return out;
}

/** Delete files under `root` and the folders they leave empty, up to (not including) `stop`. */
export function removeFiles(root: string, paths: string[], stop = '.agents'): void {
  const top = join(root, stop);
  for (const p of paths) {
    const abs = join(root, p);
    rmSync(abs, { force: true });
    for (let d = dirname(abs); d.startsWith(top) && d !== top; d = dirname(d)) {
      try {
        rmdirSync(d);
      } catch {
        break;
      }
    }
  }
}

/**
 * Bring `.agents/` in line with a profile (`config`, design §9): full writes the role files and the skills'
 * `references/`, light removes them. The generated copies (`.claude/skills/`, `rs-*`) follow when the
 * caller regenerates.
 */
export function applyProfile(
  root: string,
  profile: Profile,
): { written: string[]; removed: string[] } {
  if (profile === 'light') {
    const removed = outOfProfile(root, 'light');
    removeFiles(root, removed);
    return { written: [], removed };
  }
  const written: string[] = [];
  for (const w of inFullOnly()) {
    const abs = join(root, w.path);
    if (existsSync(abs) && readFileSync(abs, 'utf8') === w.content) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, w.content);
    written.push(w.path);
  }
  return { written, removed: [] };
}
