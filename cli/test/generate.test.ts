import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runInstall } from '../src/commands/install.js';
import { defaultsAsker } from '../src/lib/ask.js';
import { localDelegation, renderDelegation, WRITES } from '../src/lib/agents-md.js';
import { GROUPS, type BindingsV2 } from '../src/lib/bindings.js';
import {
  denyRules,
  forcePushRules,
  generateVendorFiles,
  mergeReleaseRules,
  readGroup,
  tagPushRules,
} from '../src/lib/generate.js';
import { redLines } from '../src/lib/harness.js';
import { deniedBy } from './helpers/claude-bash-rule.js';
import { splitFrontmatter } from '../src/lib/skills.js';

/** An install; `full` by default here, since the rs-* agents and role files come with that profile only. */
async function installed(vendors: string[], profile: 'light' | 'full' = 'full'): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), 'reins-gen-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(join(d, 'package.json'), '{}');
  await runInstall({
    mode: 'auto',
    profile,
    asker: defaultsAsker,
    cwd: d,
    detectVendors: () =>
      (['claude', 'openai', 'google', 'cursor'] as const).map((name) => ({
        name,
        cli: name,
        detected: vendors.includes(name),
      })),
  });
  return d;
}

const multi = (d: string, groups: string, profile: 'light' | 'full' = 'full'): void =>
  writeFileSync(
    join(d, '.agents/harness/bindings.yaml'),
    `schema: reins/bindings@2\nmode: multi\nprofile: ${profile}\ndefault: { vendor: claude, model: claude-opus-5-5 }\ngroups:\n${groups}`,
  );

/** Bindings with only an auditor group of this vendor and model. */
const doc = (vendor: string, model: string): BindingsV2 => ({
  schema: 'reins/bindings@2',
  mode: 'multi',
  groups: { auditor: { vendor, model } },
});

describe('Claude Code generator (design §6)', () => {
  it('single mode generates no agent file', async () => {
    const g = generateVendorFiles(await installed(['claude']));
    expect(g.writes.filter((w) => w.path.startsWith('.claude/agents/'))).toEqual([]);
  });

  it('the auditor is read-only on every vendor (021 S-7)', async () => {
    const d = await installed(['claude']);
    // a Claude auditor: its agent file withholds the write tools
    multi(d, '  auditor: { vendor: claude, model: claude-fable-5-1 }\n');
    const file = generateVendorFiles(d).writes.find(
      (w) => w.path === '.claude/agents/rs-auditor.md',
    )!;
    const tools = String(splitFrontmatter(file.content).data?.['disallowedTools']);
    for (const t of ['Edit', 'Write', 'NotebookEdit']) expect(tools).toContain(t);
    // another vendor's auditor: the call line asks for no write access
    const openai = renderDelegation(doc('openai', 'gpt-6-astra'));
    expect(openai).toContain(
      '| auditor/auditor | openai gpt-6-astra | `codex exec -m gpt-6-astra -s read-only -` (task on stdin) |',
    );
    expect(openai).not.toContain('workspace-write');
    expect(renderDelegation(doc('google', 'gemini-4-argon-high'))).toContain(
      '--model gemini-4-argon-high --mode plan`',
    );
    // a person's own table is drawn by the same renderer
    expect(
      localDelegation(doc('claude', 'claude-opus-5-5'), doc('openai', 'gpt-6-astra')),
    ).toContain('-s read-only -`');
  });

  it('a group is called with write access exactly when one of its roles writes (021 S-7)', () => {
    const writing = GROUPS.filter((g) => {
      const roles = readGroup(
        readFileSync(join(process.cwd(), 'harness/roles', `${g}.md`), 'utf8'),
      ).roles;
      return Object.values(roles).some((r) => r.tools?.write === true);
    });
    expect(writing.toSorted()).toEqual([...WRITES].toSorted());
  });

  it('multi: one rs- file per role on a Claude model, with its model, must_not and tools', async () => {
    const d = await installed(['claude']);
    multi(
      d,
      '  pl: { models: [ { vendor: claude, model: claude-sonnet-5-5 }, { vendor: openai, model: gpt-6.1-terra } ] }\n  executor: { vendor: claude, model: claude-haiku-5-5 }\n',
    );
    const g = generateVendorFiles(d);
    const paths = g.writes.map((w) => w.path).filter((p) => p.startsWith('.claude/agents/'));
    expect(paths).toContain('.claude/agents/rs-pl-control.md');
    expect(paths).toContain('.claude/agents/rs-executor-researcher.md');
    // the reviewers run on the second (openai) model: no Claude file, the delegation table calls codex
    expect(paths).not.toContain('.claude/agents/rs-pl-code-reviewer.md');
    const researcher = g.writes.find((w) => w.path === '.claude/agents/rs-executor-researcher.md')!;
    const { data, body } = splitFrontmatter(researcher.content);
    expect(data?.['model']).toBe('claude-haiku-5-5');
    expect(String(data?.['disallowedTools'])).toContain('Write');
    expect(body).toContain('write files');
    expect(body).not.toMatch(/reins (check|gate|status|unit)/);
  });

  it('light + multi: no rs-* file and no role files; the table calls a subagent of the model (spec 025 D-5)', async () => {
    const d = await installed(['claude'], 'light');
    expect(existsSync(join(d, '.agents/harness/roles'))).toBe(false);
    multi(d, '  executor: { vendor: claude, model: claude-haiku-5-5 }\n', 'light');
    const g = generateVendorFiles(d);
    expect(g.writes.filter((w) => w.path.startsWith('.claude/agents/'))).toEqual([]);
    // even with the role files there, light makes no agent file
    const full = await installed(['claude']);
    multi(full, '  executor: { vendor: claude, model: claude-haiku-5-5 }\n', 'light');
    expect(
      generateVendorFiles(full).writes.filter((w) => w.path.startsWith('.claude/agents/')),
    ).toEqual([]);
  });

  it('settings.json denies secrets without hiding templates, and force push / hook bypass', async () => {
    const g = generateVendorFiles(await installed(['claude']));
    const deny = (
      JSON.parse(g.writes.find((w) => w.path === '.claude/settings.json')!.content) as {
        permissions: { deny: string[] };
      }
    ).permissions.deny;
    expect(deny).toContain('Read(**/.env)');
    expect(deny).toContain('Read(**/*.env)');
    expect(deny).toContain('Read(**/.env.*.local)');
    expect(deny).not.toContain('Read(**/.env.*)'); // would hide .env.example
    expect(deny).toContain('Bash(git push --force *)');
    expect(deny).toContain('Bash(git commit --no-verify *)');
  });

  it('the team rules leave force-with-lease to each person; force, +refspec and hook bypass stay denied (024 revision 1, V-8)', () => {
    const rules = forcePushRules();
    expect(rules.some((r) => r.includes('--force-with-lease'))).toBe(false);
    for (const allowed of [
      'git push --force-with-lease origin fix/0.3.4',
      'git push --force-with-lease',
      'git push origin fix/x --force-with-lease',
      'git push -u origin fix/0.3.4',
    ])
      expect(deniedBy(rules, allowed), allowed).toBeUndefined();
    for (const denied of [
      'git push --force origin fix/x',
      'git push -f origin fix/x',
      'git push origin fix/x --force', // review 6: after other arguments
      'git push origin fix/x -f',
      'git push origin --force fix/x',
      'git push origin +master',
      'git push origin HEAD:+x',
      'git push --no-verify origin fix/x',
      'git push origin fix/x --no-verify',
      'git push --force-with-lease origin fix/x --no-verify',
      'git commit --no-verify -m x',
      'git commit -n -m x',
      'git commit -m x --no-verify',
      'git commit -m x -n',
    ])
      expect(deniedBy(rules, denied), denied).toBeDefined();
  });
});

describe('merging and releasing are denied (spec 025 R-3, D-4)', () => {
  const C6 = ['gh pr merge', 'npm publish', 'gh release create', 'gh workflow run'];
  const rules = mergeReleaseRules(C6, ['master']);

  it('denies the merge and release commands and every push to the default branch', () => {
    for (const denied of [
      'gh pr merge',
      'gh pr merge 42 --rebase --delete-branch',
      'npm publish',
      'npm publish --tag next',
      'gh release create v1.0.0 --notes x',
      'gh workflow run publish.yml -f version=1.0.0',
      'git push origin master',
      'git push -u origin master',
      'git push upstream master',
      'git push origin master --tags',
      'git push origin HEAD:master',
      'git push origin fix/x:master',
      'git push origin HEAD:refs/heads/master',
      'git push origin --delete master',
    ])
      expect(deniedBy(rules, denied), denied).toBeDefined();
  });

  it('never blocks pushing a work branch', () => {
    for (const allowed of [
      'git push',
      'git push -u origin docs/0.4-reset',
      'git push origin feat/master-list',
      'git push origin feature/master',
      'git push origin master-fix',
      'git push origin fix/x:fix/x',
      'git push origin HEAD:feat/x',
      'git push origin master:fix/backup', // the default branch as the source, a work branch as the target
      'git push --force-with-lease origin fix/0.4',
      'gh pr create --fill',
      'gh pr view 42',
      'npm pack',
    ])
      expect(deniedBy(rules, allowed), allowed).toBeUndefined();
    // the whole team list: secrets, force push and these together still let a work branch through
    const all = denyRules(redLines(join(process.cwd(), 'harness')), ['master']);
    for (const ok of ['git push -u origin docs/0.4-reset', 'git push origin HEAD:feat/x'])
      expect(deniedBy(all, ok), ok).toBeUndefined();
    expect(deniedBy(all, 'git push origin master')).toBeDefined();
  });

  it('denies every package manager publish and tag pushes; work branch pushes still go (plan 2 gaps)', () => {
    const all = denyRules(redLines(join(process.cwd(), 'harness')), ['master']);
    for (const denied of [
      'npm publish',
      'pnpm publish',
      'pnpm publish --no-git-checks --tag next',
      'yarn publish',
      'yarn publish --new-version 1.0.0',
      'yarn npm publish',
      'yarn npm publish --access public',
      'bun publish',
      'bun publish --dry-run',
      'git push --tags',
      'git push --tags origin',
      'git push origin --tags',
      'git push -u origin fix/x --tags',
      'git push origin fix/x --tags --no-verify',
      'git push --follow-tags',
      'git push --follow-tags origin fix/x',
      'git push origin fix/x --follow-tags',
      'git push origin refs/tags/v1.0.0',
      'git push origin v1.0.0:refs/tags/v1.0.0',
      'git push origin :refs/tags/v1.0.0',
    ])
      expect(deniedBy(all, denied), denied).toBeDefined();
    for (const allowed of [
      'git push',
      'git push -u origin docs/0.4-reset',
      'git push origin feat/tags',
      'git push origin fix/follow-tags-x',
      'git push origin HEAD:feat/tags',
      'git push origin release/refs-tags',
      'git tag -l',
      'pnpm pack',
      'yarn npm info reins',
      'bun run publish-docs',
    ])
      expect(deniedBy(all, allowed), allowed).toBeUndefined();
    // the tag rules are part of the team list
    for (const r of tagPushRules()) expect(all).toContain(r);
  });

  it('install reads the default branch into install.yaml; the deny rules name it', async () => {
    const d = await installed(['claude'], 'light');
    // a fresh repository: HEAD names the branch git init made
    const head = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      cwd: d,
      encoding: 'utf8',
    }).trim();
    const pin = readFileSync(join(d, '.agents/harness/install.yaml'), 'utf8');
    expect(pin).toContain(`default_branch: ${head}`);
    const deny = generateVendorFiles(d).writes.find(
      (w) => w.path === '.claude/settings.json',
    )!.deny!;
    expect(deny).toContain(`Bash(git push * ${head})`);
    expect(deny).toContain('Bash(gh pr merge *)');
    // another name pinned by hand is what the rules follow
    writeFileSync(
      join(d, '.agents/harness/install.yaml'),
      pin.replace(/default_branch: .*/, 'default_branch: trunk'),
    );
    const now = generateVendorFiles(d).writes.find(
      (w) => w.path === '.claude/settings.json',
    )!.deny!;
    expect(now).toContain('Bash(git push *:trunk)');
    expect(now).not.toContain(`Bash(git push * ${head})`);
  });

  it('a default branch read from origin/HEAD; unknown covers main and master', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-gen-'));
    const git = (...a: string[]) => execFileSync('git', a, { cwd: d, stdio: 'ignore' });
    git('init', '-q', '-b', 'work');
    git('update-ref', 'refs/remotes/origin/trunk', '4b825dc642cb6eb9a060e54bf8d69288fbee4904');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
    const { defaultBranch } = await import('../src/lib/git.js');
    expect(defaultBranch(d)).toBe('trunk');
    git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
    expect(defaultBranch(d)).toBeNull(); // HEAD is "work", no main or master
    const deny = denyRules(redLines(join(process.cwd(), 'harness')));
    for (const b of ['main', 'master'])
      expect(deniedBy(deny, `git push origin ${b}`), b).toBeDefined();
  });
});
