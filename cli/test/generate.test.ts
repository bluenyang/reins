import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runInstall } from '../src/commands/install.js';
import { defaultsAsker } from '../src/lib/ask.js';
import { localDelegation, renderDelegation, WRITES } from '../src/lib/agents-md.js';
import { GROUPS, type BindingsV2 } from '../src/lib/bindings.js';
import { forcePushRules, generateVendorFiles, readGroup } from '../src/lib/generate.js';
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
    const doc = (vendor: string, model: string): BindingsV2 => ({
      schema: 'reins/bindings@2',
      mode: 'multi',
      groups: { auditor: { vendor, model } },
    });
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
