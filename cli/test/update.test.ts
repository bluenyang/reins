import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, parseDocument, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { configureBindings, formatGenerated } from '../src/commands/configure.js';
import { retiredFiles, runInstall } from '../src/commands/install.js';
import {
  beforeGuide,
  changesBetween,
  changesByVersion,
  formatUpdate,
  newer,
  PREVIOUS_WARNING,
  planReset,
  RETIRED_SKILLS,
  runUpdate,
} from '../src/commands/update.js';
import { onboardingNote, reconcileNote, resetNote, tidyNote } from '../src/lib/agents-md.js';
import { defaultsAsker } from '../src/lib/ask.js';
import { parseBlocks } from '../src/lib/blocks.js';
import { MANIFEST, sha } from '../src/lib/generate.js';
import { renderGateScript, requiredGates } from '../src/lib/gate-script.js';
import { scriptedPrompter } from '../src/lib/prompter.js';
import { packageHarness } from '../src/lib/upstream.js';

const claude = () =>
  (['claude', 'openai', 'google', 'cursor'] as const).map((name) => ({
    name,
    cli: name,
    detected: name === 'claude',
  }));

const count = (text: string, part: string) => text.split(part).length - 1;

/** An install pinned to `version`, with the project's own section and AGENTS.md changed by `edit`. */
async function installedAt(version: string, edit: (agents: string) => string): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), 'reins-tidy-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(join(d, 'package.json'), '{}');
  await runInstall({ mode: 'auto', asker: defaultsAsker, cwd: d, detectVendors: claude });
  const pin = join(d, '.agents/harness/install.yaml');
  writeFileSync(pin, readFileSync(pin, 'utf8').replace(/version: .*/, `version: ${version}`));
  const a = join(d, 'AGENTS.md');
  writeFileSync(a, edit(`${readFileSync(a, 'utf8')}\n## Project\n\nShipping 1.2 this week.\n`));
  return d;
}

const agentsMd = (d: string) => readFileSync(join(d, 'AGENTS.md'), 'utf8');

const onboarded = (a: string) =>
  a.replace(
    /<!-- reins:onboarding pending -->\n> \*\*Onboarding[^\n]*\n/,
    '<!-- reins:onboarding done -->\n',
  );

const runYes = (d: string) => runUpdate({ cwd: d, detectVendors: claude, yes: true });

// every 0.3 pin also gets the 0.4 reset note (design §7); these tests are about the guide note
const withoutReset = (a: string) => a.replace(`\n${resetNote('light')}\n`, '');

async function installedWithHook(preCommit?: string): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { check: 'node -e 0' } }));
  mkdirSync(join(d, '.husky'));
  await runInstall({ mode: 'auto', asker: defaultsAsker, cwd: d, detectVendors: claude });
  if (preCommit !== undefined) writeFileSync(join(d, '.husky/pre-commit'), preCommit);
  return d;
}

const preCommitHook = (d: string) => readFileSync(join(d, '.husky/pre-commit'), 'utf8');

const putFile = (d: string, p: string, c: string) => {
  mkdirSync(join(d, p, '..'), { recursive: true });
  writeFileSync(join(d, p), c);
};

const runWith = (d: string, o: { force?: boolean; dryRun?: boolean } = {}) =>
  runUpdate({ cwd: d, detectVendors: claude, yes: !o.dryRun, ...o });

const read = (d: string, p: string) => readFileSync(join(d, p), 'utf8');

async function oldInstall(): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), 'reins-up02-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(join(d, 'package.json'), '{}');
  await runInstall({ mode: 'auto', asker: defaultsAsker, cwd: d, detectVendors: claude });
  const put = (p: string, c: string) => {
    mkdirSync(join(d, p, '..'), { recursive: true });
    writeFileSync(join(d, p), c);
  };
  // what 0.2.0 left behind
  put(
    '.agents/harness/bindings.yaml',
    'schema: reins/bindings@1\nmode: auto\nvendors:\n  claude: { cli: claude, available: true }\nroles:\n  pm: { vendor: claude, model: claude-fable-5-1 }\n  code-review: { vendor: openai, model: gpt-6.1-sol }\nescalation: [pl, pm, advisor, user]\n',
  );
  put('.agents/harness/policy/stops.yaml', 'stops: []\n');
  put('.agents/skills/reins-loop/SKILL.md', '---\nname: reins-loop\n---\n');
  put('.agents/SKILLS.md', '# Skills\n');
  put('.claude/agents/reins-pm.md', 'old\n');
  put(
    '.husky/pre-commit',
    'echo mine\n# reins:begin hooks\nnpx @bluenyang/reins check --stage pre-commit\n# reins:end hooks\n',
  );
  put(
    '.claude/settings.json',
    JSON.stringify({
      hooks: {
        PreToolUse: [
          {
            hooks: [
              { command: 'npx -y @bluenyang/reins@0.2.0 hook pre-tool-use' },
              { command: 'echo same-matcher' },
            ],
          },
          { hooks: [{ command: 'echo mine' }] },
        ],
      },
    }),
  );
  put('.loctx/bus/x.request.yaml', 'a: 1\n');
  put('.loctx/journal.jsonl', '{}\n');
  put('.loctx/history/keep.md', 'keep\n');
  put('.loctx/bindings.local.yaml', 'schema: reins/bindings-local@1\nvendors: {}\n');
  put(
    'AGENTS.md',
    '# AGENTS.md\n\nMy rules.\n\n<!-- reins:begin workflow v=0.1.0 -->\n## Workflow\n- reins status\n<!-- reins:end workflow -->\n',
  );
  return d;
}

describe('reins update', () => {
  it('compares versions and slices the changelog', () => {
    expect(newer('0.2.0', '0.1.9')).toBe(true);
    expect(newer('0.1.0', '0.1.0')).toBe(false);
    const cl = '## 0.3.0\n- c [skill]\n## 0.2.0\n- b\n## 0.1.0\n- a\n';
    expect(changesBetween(cl, '0.1.0', '0.3.0')).toEqual(['c [skill]', 'b']);
  });

  it('groups the changelog under each version, newest first (024 S-1, S-2, V-2)', () => {
    const cl = [
      '# reins harness changelog',
      '',
      '## 0.3.3',
      '- Stable 2026-11-17 (same harness as rc.1).',
      '- gates',
      '',
      '## 0.3.2',
      '- Stable 2026-11-15 (same harness as rc.1).',
      '- flow',
      '',
      '## 0.3.1',
      '- Stable 2026-11-11 (same harness as rc.2).',
      '',
      '## 0.3.0',
      '- harness only',
      '',
      '## 0.2.9',
      '',
      '## 0.2.8',
      '- old',
    ].join('\n');
    const groups = changesByVersion(cl, '0.3.0-rc.1', '0.3.3');
    // 0.3.0 is outside (0.3.0-rc.1, 0.3.3]: `newer` reads the rc suffix as 0 (S-1)
    expect(groups).toEqual([
      { version: '0.3.3', items: ['Stable 2026-11-17 (same harness as rc.1).', 'gates'] },
      { version: '0.3.2', items: ['Stable 2026-11-15 (same harness as rc.1).', 'flow'] },
      { version: '0.3.1', items: ['Stable 2026-11-11 (same harness as rc.2).'] },
    ]);
    expect(changesBetween(cl, '0.3.0-rc.1', '0.3.3')).toEqual(groups.flatMap((g) => g.items));
    // a version without entries is left out; an empty range gives nothing
    expect(changesByVersion(cl, '0.2.7', '0.2.9').map((g) => g.version)).toEqual(['0.2.8']);
    expect(changesByVersion(cl, '0.3.3', '0.3.3')).toEqual([]);
    expect(changesBetween(cl, '0.3.3', '0.3.3')).toEqual([]);

    const report = formatUpdate(
      {
        root: '/x',
        from: '0.3.0-rc.1',
        to: '0.3.3',
        cliFrom: '0.3.0-rc.1',
        cliTo: '0.3.3',
        changes: changesBetween(cl, '0.3.0-rc.1', '0.3.3'),
        changesByVersion: groups,
        overrides: [],
        removed: [],
        cleanup: [],
        handEdited: [],
      },
      true,
    ).split('\n');
    const at = (l: string) => report.indexOf(l);
    expect(at('  0.3.3')).toBeGreaterThan(0);
    expect(at('  0.3.3')).toBeLessThan(at('  0.3.2'));
    expect(at('  0.3.2')).toBeLessThan(at('  0.3.1'));
    expect(report).not.toContain('  0.3.0');
    const stable32 = at('    · Stable 2026-11-15 (same harness as rc.1).');
    expect(stable32).toBeGreaterThan(at('  0.3.2'));
    expect(stable32).toBeLessThan(at('  0.3.1'));
    expect(report.filter((l) => l.startsWith('  · '))).toEqual([]);
  });

  it('the report marks a rewritten generated file ~ and only a new one + (022 S-28, V-8)', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    // the rs-* agents come with the full profile (spec 025 D-5)
    await runInstall({
      mode: 'auto',
      profile: 'full',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: claude,
    });
    const on = await configureBindings({
      cwd: d,
      mode: 'multi',
      set: ['implementer=claude-sonnet-5-5'],
    });
    const code = '.claude/agents/rs-implementer-code.md';
    const qa = '.claude/agents/rs-implementer-qa.md';
    // config: the files of a group just switched on are new
    expect(on.generated?.created).toEqual(expect.arrayContaining([code, qa]));
    // what `config` prints: a new file is +, never ~
    expect(formatGenerated(on.generated!)).toContain(`  + ${code}`);
    expect(formatGenerated(on.generated!)).not.toContain(`  ~ ${code}`);
    // an earlier reins wrote other text into one file (nobody edited it), and another file is gone
    const m = join(d, MANIFEST);
    const was = sha(readFileSync(join(d, code), 'utf8'));
    writeFileSync(join(d, code), 'written by an earlier reins\n');
    writeFileSync(m, readFileSync(m, 'utf8').replace(was, sha('written by an earlier reins\n')));
    rmSync(join(d, qa));
    for (const dryRun of [true, false]) {
      const r = await runUpdate({ cwd: d, detectVendors: claude, dryRun, yes: !dryRun });
      const lines = formatUpdate(r, dryRun).split('\n');
      expect(lines, String(dryRun)).toContain(`  ~ ${code}`);
      expect(lines, String(dryRun)).not.toContain(`  + ${code}`);
      expect(lines, String(dryRun)).toContain(`  + ${qa}`);
      expect(lines, String(dryRun)).not.toContain(`  ~ ${qa}`);
      expect(r.install?.generated?.created).toEqual([qa]);
    }
    expect(readFileSync(join(d, code), 'utf8')).not.toContain('earlier reins');
    // config: a model change rewrites the group's files; none of them is new
    const again = await configureBindings({ cwd: d, set: ['implementer=claude-haiku-5-5'] });
    expect(again.generated?.written).toContain(code);
    expect(again.generated?.created).toEqual([]);
    expect(formatGenerated(again.generated!)).toContain(`  ~ ${code}`);
    expect(formatGenerated(again.generated!).some((l) => l.startsWith('  + '))).toBe(false);
    // a group switched off: its files are removed and printed as -
    const off = await configureBindings({ cwd: d, off: ['implementer'] });
    expect(formatGenerated(off.generated!)).toContain(`  - ${code}`);
  });

  describe('the AGENTS.md guide note for installs made before it (022 S-20..S-20b, V-5)', () => {
    const TIDY = '<!-- reins:tidy pending -->';

    it('which versions are from before the guide', () => {
      for (const v of ['0.3.0', '0.3.1', '0.3.0-rc.4', '0.3.1-rc.2'])
        expect(beforeGuide(v), v).toBe(true);
      for (const v of ['0.2.0', '0.1.5', '0.3.2', '0.3.2-rc.1', '0.3.10', '0.4.0', '1.0.0'])
        expect(beforeGuide(v), v).toBe(false);
    });

    it('a 0.3.1 install gets the note once, and its own text is left as it was', async () => {
      const d = await installedAt('0.3.1', onboarded);
      const before = agentsMd(d);
      expect(before).not.toContain('reins:tidy');
      const r = await runYes(d);
      const after = agentsMd(d);
      expect(count(after, TIDY)).toBe(1);
      // nothing but the note was added: the project's section is byte for byte what it was
      expect(withoutReset(after).replace(`\n${tidyNote()}\n`, '')).toBe(before);
      expect(after).toContain('## Project\n\nShipping 1.2 this week.\n');
      expect(r.install?.notes.some((n) => n.includes('AGENTS.md guide'))).toBe(true);
      expect(existsSync(join(d, '.agents/harness/templates/agents-md-guide.md'))).toBe(true);
      // the pin moved on, so a second update adds nothing
      await runYes(d);
      expect(agentsMd(d)).toBe(after);
    });

    it('the dry run plans the same note and writes nothing', async () => {
      const d = await installedAt('0.3.0', onboarded);
      const before = agentsMd(d);
      const r = await runUpdate({ cwd: d, detectVendors: claude, dryRun: true });
      expect(agentsMd(d)).toBe(before);
      expect(r.install?.applied?.changed).toContain('AGENTS.md');
    });

    it('no note when one is there already, done or pending', async () => {
      for (const state of ['done', 'pending']) {
        const d = await installedAt('0.3.1', (a) =>
          onboarded(a).replace('# AGENTS.md\n', `# AGENTS.md\n\n<!-- reins:tidy ${state} -->\n`),
        );
        const before = agentsMd(d);
        await runYes(d);
        expect(withoutReset(agentsMd(d)), state).toBe(before);
      }
    });

    it('no note while an onboarding or a reconcile is pending: that procedure follows the guide', async () => {
      const fresh = await installedAt('0.3.1', (a) => a);
      expect(agentsMd(fresh)).toContain('<!-- reins:onboarding pending -->');
      await runYes(fresh);
      expect(agentsMd(fresh)).not.toContain('reins:tidy');
      const rec = await installedAt('0.3.1', (a) =>
        onboarded(a).replace('# AGENTS.md\n', '# AGENTS.md\n\n<!-- reins:reconcile pending -->\n'),
      );
      await runYes(rec);
      expect(agentsMd(rec)).not.toContain('reins:tidy');
    });

    it('an install already on 0.3.2 or later gets none', async () => {
      const d = await installedAt('0.3.2', onboarded);
      const before = agentsMd(d);
      await runYes(d);
      expect(count(agentsMd(d), '<!-- reins:reset pending -->')).toBe(1);
      expect(withoutReset(agentsMd(d))).toBe(before);
    });

    it('the onboarding and reconcile notes point at the guide', () => {
      const g = '`.agents/harness/templates/agents-md-guide.md`';
      for (const n of [onboardingNote(false), onboardingNote(true), reconcileNote('x'), tidyNote()])
        expect(n).toContain(g);
    });

    it('the reset to-do offers removing the 0.3 records, open branches first (0.4.0-rc.2 cleanup trial)', () => {
      // in the trial, allot's open PR still held its spec under .agents/intent/: removing the folder on master first conflicts
      for (const n of [resetNote('light'), resetNote('full')]) {
        expect(n).toContain('ask the person whether to remove them from the repository');
        expect(n).toContain('open branches and pull requests');
        expect(n).toContain('move them to `.agents/spec/` on that branch');
        expect(n).toContain('`.loctx/intent/`');
        expect(n).not.toContain('a spec in progress can be continued');
      }
      const onboard = readFileSync(join(process.cwd(), 'skills/onboard/SKILL.md'), 'utf8');
      expect(onboard).toContain('ask whether to remove them from the repository');
      expect(onboard).toContain('open branches and pull requests');
    });

    it('the tidy and reset notes do not block other work; onboarding and reconcile come first (0.4.0-rc.1 trial)', () => {
      // in the rc.1 trial an agent refused the person's request because the reset note said "do this first"
      const nonBlocking = 'It does not block other work';
      for (const n of [tidyNote(), resetNote('light'), resetNote('full')]) {
        expect(n).toContain(nonBlocking);
        expect(n).not.toContain('do this first');
      }
      for (const n of [onboardingNote(false), reconcileNote('x')])
        expect(n).toContain('do this first');
      const onboard = readFileSync(join(process.cwd(), 'skills/onboard/SKILL.md'), 'utf8');
      expect(onboard).toContain(
        'tidy and reset are offered first but never block what the person asks for',
      );
    });
  });

  it('brings an old pin and a hand-edited harness file back to upstream, keeping bindings', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: claude,
    });
    const pin = join(d, '.agents/harness/install.yaml');
    writeFileSync(pin, readFileSync(pin, 'utf8').replace(/version: .*/, 'version: 0.0.9'));
    const role = join(d, '.agents/harness/templates/spec.md');
    writeFileSync(role, `${readFileSync(role, 'utf8')}\nold text\n`);
    const b = join(d, '.agents/harness/bindings.yaml');
    writeFileSync(
      b,
      `${readFileSync(b, 'utf8')}groups:\n  auditor: { vendor: claude, model: claude-fable-5-1 }\n`,
    );

    const r = await runUpdate({ cwd: d, detectVendors: claude, now: new Date(2026, 9, 25, 14, 0) });
    expect(r.from).toBe('0.0.9');
    expect(r.cliTo).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
    expect(r.cliFrom).toMatch(/^\d|^none$/);
    expect(r.changes.length).toBeGreaterThan(0);
    expect(r.changesByVersion.flatMap((g) => g.items)).toEqual(r.changes);
    expect(readFileSync(role, 'utf8')).not.toContain('old text');
    expect(readFileSync(b, 'utf8')).toContain('model: claude-fable-5-1');
    expect(readFileSync(pin, 'utf8')).toContain(
      `version: ${readFileSync('harness/VERSION', 'utf8').trim()}`,
    );
    expect(existsSync(join(d, '.loctx/history'))).toBe(false);
  });

  it('keeps release: and keys it does not know across update (C-1)', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: claude,
    });
    const pin = join(d, '.agents/harness/install.yaml');
    const extra =
      'release:\n  workflows:\n    - file: publish.yml\n      inputs:\n        version: "{version}"\n      approval: npm-staged\nfuture_key: { a: 1 }\n';
    writeFileSync(pin, readFileSync(pin, 'utf8') + extra);
    await runUpdate({ cwd: d, detectVendors: claude });
    const after = parse(readFileSync(pin, 'utf8')) as Record<string, unknown>;
    expect(after['release']).toEqual({
      workflows: [
        { file: 'publish.yml', inputs: { version: '{version}' }, approval: 'npm-staged' },
      ],
    });
    expect(after['future_key']).toEqual({ a: 1 });
  });

  it('removes upstream files this version no longer ships, keeps the project files', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: claude,
    });
    const h = join(d, '.agents/harness');
    const packaged = readFileSync(join(packageHarness(), 'CHANGELOG.md'), 'utf8');
    writeFileSync(join(h, 'CHANGELOG.md'), packaged + '- an older line\n');
    writeFileSync(join(h, 'notes.md'), 'mine\n');

    const dry = await runUpdate({ cwd: d, detectVendors: claude, dryRun: true });
    expect(dry.install?.applied?.removed).toEqual(['.agents/harness/CHANGELOG.md']);
    expect(existsSync(join(h, 'CHANGELOG.md'))).toBe(true);

    const r = await runUpdate({ cwd: d, detectVendors: claude });
    expect(r.install?.applied?.removed).toEqual(['.agents/harness/CHANGELOG.md']);
    expect(existsSync(join(h, 'CHANGELOG.md'))).toBe(false);
    expect(existsSync(join(h, 'gates.yaml'))).toBe(true);
    expect(readFileSync(join(h, 'notes.md'), 'utf8')).toBe('mine\n');
  });

  it('retiredFiles lists upstream-owned files this version no longer ships', () => {
    const up = ['CHANGELOG.md', 'VERSION', 'roles/pm.md', 'knowledge-seeds/a.md'];
    const have = [
      'VERSION',
      'roles/pm.md',
      'roles/pl-old.md',
      'policy/stops.yaml',
      'CHANGELOG.md',
      'notes.md',
      'gates.yaml',
    ];
    expect(retiredFiles(have, up)).toEqual([
      'roles/pl-old.md',
      'policy/stops.yaml',
      'CHANGELOG.md',
    ]);
  });

  it('refuses where reins is not installed', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    expect((await runUpdate({ cwd: d })).refused).toMatch(/not installed/);
  });

  it('keeps a 0.3 hook block with the project gates (review: update deleted it)', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { check: 'node -e 0' } }));
    mkdirSync(join(d, '.husky'));
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: claude,
      hooks: true,
    });
    const before = readFileSync(join(d, '.husky/pre-commit'), 'utf8');
    expect(before).toContain('sh .agents/harness/run-gates.sh pre-commit');
    const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
    expect(r.removed).toEqual([]);
    expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toBe(before);
  });

  describe('hook blocks and the gate script (021 S-9, S-11)', () => {
    const LINE = 'sh .agents/harness/run-gates.sh pre-commit';

    it('the block 0.3.0 wrote (the gate commands themselves) becomes the one line; what it held is shown', async () => {
      const d = await installedWithHook(
        'echo mine\n# reins:begin hooks\nnpm run check\necho added-by-user\n# reins:end hooks\necho after\n',
      );
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(preCommitHook(d)).toBe(
        `echo mine\n# reins:begin hooks\n${LINE}\n# reins:end hooks\necho after\n`,
      );
      const note = r.install?.notes.find((n) => n.startsWith('.husky/pre-commit:'));
      expect(note).toContain('it held: npm run check && echo added-by-user');
      // and the person running update sees it: the report prints it (021 S-32)
      const report = formatUpdate(r, false);
      expect(report).toContain(
        '• .husky/pre-commit: the reins hooks block now calls the gate script — it held: npm run check && echo added-by-user',
      );
      expect(report).not.toContain('onboarding');
      expect(report).not.toContain('next: open your agent');
      // the second run changes nothing
      const again = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(again.install?.notes.some((n) => n.startsWith('.husky/pre-commit:'))).toBe(false);
    });

    it('a husky file without a block is not touched; the line is proposed', async () => {
      const d = await installedWithHook('echo mine\n');
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(preCommitHook(d)).toBe('echo mine\n');
      expect(r.install?.notes.some((n) => n.startsWith('hook proposal (husky)'))).toBe(true);
      expect(formatUpdate(r, false)).toContain(
        '• hook proposal (husky): add `sh .agents/harness/run-gates.sh pre-commit`',
      );
    });

    it('update writes the script back, without touching gates.yaml, and the script reads it (024 S-15, S-18)', async () => {
      const d = await installedWithHook();
      const gates = join(d, '.agents/harness/gates.yaml');
      const script = join(d, '.agents/harness/run-gates.sh');
      rmSync(script);
      rmSync(join(d, '.agents/harness/generated.yaml'));
      const text = readFileSync(gates, 'utf8').replace('npm run check', "npm run check -- --it's");
      writeFileSync(gates, text);
      await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(readFileSync(gates, 'utf8')).toBe(text);
      expect(readFileSync(script, 'utf8')).toBe(renderGateScript());
      expect(requiredGates(readFileSync(gates, 'utf8'))).toContain("npm run check -- --it's");
    });

    it('the report names a settings.json it could not merge, and a hand-edited file once (021 S-32)', async () => {
      const d = await installedWithHook();
      writeFileSync(join(d, '.claude/settings.json'), '{ broken');
      const script = join(d, '.agents/harness/run-gates.sh');
      writeFileSync(script, `${readFileSync(script, 'utf8')}echo mine\n`);
      const report = formatUpdate(
        await runUpdate({ cwd: d, detectVendors: claude, yes: true }),
        false,
      );
      expect(report).toContain(
        '• left alone .claude/settings.json: not a settings object reins can merge into',
      );
      // the hand-edited script has its own line and is not repeated as a "left alone" notice
      expect(report).not.toContain('left alone .agents/harness/run-gates.sh');
      expect(report).toContain('• .agents/harness/run-gates.sh was edited by hand');
    });

    it('a 0.3.3 script with the commands written in is replaced; gates.yaml is not a generated file (024 S-17, S-18, V-13)', async () => {
      const d = await installedWithHook();
      const script = join(d, '.agents/harness/run-gates.sh');
      const old =
        "#!/bin/sh\n# generated by reins from .agents/harness/gates.yaml\nrun 'npm run check'\n";
      writeFileSync(script, old);
      const m = join(d, MANIFEST);
      const doc = parse(readFileSync(m, 'utf8')) as { files: Record<string, string> };
      doc.files['.agents/harness/run-gates.sh'] = sha(old);
      writeFileSync(m, stringify(doc));
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(r.handEdited).toEqual([]);
      expect(readFileSync(script, 'utf8')).toBe(renderGateScript());
      const files = (parse(readFileSync(m, 'utf8')) as { files: Record<string, string> }).files;
      expect(Object.keys(files)).toContain('.agents/harness/run-gates.sh');
      expect(Object.keys(files)).not.toContain('.agents/harness/gates.yaml');
    });

    it('a script edited by hand is not overwritten without --force', async () => {
      const d = await installedWithHook();
      const script = join(d, '.agents/harness/run-gates.sh');
      writeFileSync(script, `${readFileSync(script, 'utf8')}echo mine\n`);
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(r.handEdited).toEqual(['.agents/harness/run-gates.sh']);
      expect(readFileSync(script, 'utf8')).toContain('echo mine');
      await runUpdate({ cwd: d, detectVendors: claude, yes: true, force: true });
      expect(readFileSync(script, 'utf8')).not.toContain('echo mine');
    });
  });

  it("update merges .claude/settings.json and keeps the user's entries without --force (021 S-5)", async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    await runInstall({ mode: 'auto', asker: defaultsAsker, cwd: d, detectVendors: claude });
    const p = join(d, '.claude/settings.json');
    const s = JSON.parse(readFileSync(p, 'utf8')) as {
      permissions: { deny: string[]; allow?: string[] };
    };
    // one permission of the user's, and a reins rule that an older version wrote and this one does not
    s.permissions.allow = ['Bash(gh *)'];
    writeFileSync(p, `${JSON.stringify(s, null, 2)}\n`);
    for (const force of [false, true]) {
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true, force });
      expect(r.handEdited).toEqual([]);
      const now = JSON.parse(readFileSync(p, 'utf8')) as typeof s;
      expect(now.permissions.allow).toEqual(['Bash(gh *)']);
      expect(now.permissions.deny).toEqual(s.permissions.deny);
    }
  });

  it('on a terminal, a hand-edited generated file is shown and overwritten only on yes', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-up-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    writeFileSync(join(d, 'package.json'), '{}');
    await runInstall({ mode: 'auto', asker: defaultsAsker, cwd: d, detectVendors: claude });
    const p = join(d, '.claude/skills/intent/SKILL.md');
    const mine = `${readFileSync(p, 'utf8').trimEnd()} \n`;
    writeFileSync(p, mine);
    const keep = await runUpdate({
      cwd: d,
      detectVendors: claude,
      prompter: scriptedPrompter([true, false, true]), // apply, do not overwrite, deny the lease (024 S-26a)
    });
    expect(keep.handEdited).toEqual(['.claude/skills/intent/SKILL.md']);
    expect(readFileSync(p, 'utf8')).toBe(mine);
    await runUpdate({ cwd: d, detectVendors: claude, prompter: scriptedPrompter([true, true]) });
    expect(readFileSync(p, 'utf8')).not.toBe(mine);
  });

  describe('moving a 0.3 install to 0.4 (spec 025 R-12, design §7)', () => {
    const OLD_SKILLS = Object.keys(RETIRED_SKILLS);
    const GATES_V1 =
      '# discovered by reins install — the loop reads only this file (design §5)\nschema: reins/gates@1\ngates:\n  test:\n    cmd: pnpm test\n    from: package.json#scripts.test\norder:\n  - test\nmutating_forbidden: true\nevidence: raw\n';
    const RECORDS: Record<string, string> = {
      '.agents/intent/001_first/intent.md': '---\nid: 001\n---\n# 첫 작업\n',
      '.agents/intent/001_first/spec.md': '---\napprovals: []\n---\n# spec\n- [ ] W-1\n',
      '.agents/audit/0.3.0.md': '# 감사\n',
      '.agents/knowledge/kept.md': '---\nid: kept\n---\nA decision.\n',
      '.loctx/ROADMAP.local.md': '# ROADMAP (local)\n\n- 0.2 계획\n',
      '.loctx/history/0.3.0.md': '# history\n',
    };
    /** Every file of the tree but .git, with its content. */
    const tree = (d: string, rel = ''): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const e of readdirSync(join(d, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (r === '.git') continue;
        if (e.isDirectory()) Object.assign(out, tree(d, r));
        else out[r] = readFileSync(join(d, r), 'utf8');
      }
      return out;
    };

    /**
     * A 0.3-shaped install: today's install made old by hand — the 0.3 pin, the three stage skills as that
     * version shipped them (their copies recorded in generated.yaml), bindings with `audit.required` and no profile, gates.yaml
     * schema 1, the AGENTS.md of that version, and records. Multi has the rs-* agents and the role files.
     */
    async function old03(version: '0.3.0' | '0.3.4', mode: 'single' | 'multi'): Promise<string> {
      const d = mkdtempSync(join(tmpdir(), 'reins-up03-'));
      execFileSync('git', ['init', '-q'], { cwd: d });
      writeFileSync(join(d, 'package.json'), '{"scripts":{"test":"node -e 0"}}');
      await runInstall({
        mode: 'auto',
        profile: 'full',
        asker: defaultsAsker,
        cwd: d,
        detectVendors: claude,
      });
      if (mode === 'multi')
        await configureBindings({ cwd: d, mode: 'multi', set: ['implementer=claude-sonnet-5-5'] });
      const pin = join(d, '.agents/harness/install.yaml');
      writeFileSync(
        pin,
        readFileSync(pin, 'utf8')
          .replace(/version: .*/, `version: ${version}`)
          .replace(/^default_branch: .*\n/m, version === '0.3.0' ? '' : '$&'),
      );
      const bp = join(d, '.agents/harness/bindings.yaml');
      const b = parseDocument(readFileSync(bp, 'utf8'));
      b.delete('profile');
      b.set('audit', b.createNode({ required: true }));
      b.setIn(['groups', 'auditor'], b.createNode({ vendor: 'claude', model: 'claude-fable-5-1' }));
      writeFileSync(bp, b.toString());
      putFile(d, '.agents/harness/gates.yaml', GATES_V1);
      const m = parse(readFileSync(join(d, MANIFEST), 'utf8')) as { files: Record<string, string> };
      for (const n of OLD_SKILLS) {
        // the SKILL.md that version shipped (git show v<version>:skills/<name>/SKILL.md; .txt so the formatter leaves it)
        const text = readFileSync(
          join(import.meta.dirname, 'fixtures', `skills-${version}`, `${n}.txt`),
          'utf8',
        );
        putFile(d, `.agents/skills/${n}/SKILL.md`, text);
        putFile(d, `.claude/skills/${n}/SKILL.md`, text);
        m.files[`.claude/skills/${n}/SKILL.md`] = sha(text);
      }
      writeFileSync(join(d, MANIFEST), `# vendor files generated by reins\n${stringify(m)}`);
      const fixture = version === '0.3.0' ? 'agents-md-0.3.0.md' : 'agents-md-0.3.4.md';
      putFile(d, 'AGENTS.md', readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf8'));
      for (const [p, c] of Object.entries(RECORDS)) putFile(d, p, c);
      return d;
    }

    it.each([
      ['0.3.0', 'single'],
      ['0.3.0', 'multi'],
      ['0.3.4', 'single'],
      ['0.3.4', 'multi'],
    ] as const)(
      '%s %s: skills, blocks, bindings, gates and the note; records kept',
      async (v, mode) => {
        const d = await old03(v, mode);
        const before = read(d, 'AGENTS.md');
        const r = await runWith(d);
        expect(r.refused).toBeUndefined();
        expect(r.handEdited).toEqual([]);
        // the stage skills are gone, with their copies; the 0.4 ones are there
        for (const n of OLD_SKILLS) {
          expect(existsSync(join(d, '.agents/skills', n)), n).toBe(false);
          expect(existsSync(join(d, '.claude/skills', n)), n).toBe(false);
        }
        for (const n of ['intent', 'plan', 'gates'])
          expect(existsSync(join(d, '.claude/skills', n, 'SKILL.md')), n).toBe(true);
        // AGENTS.md: the 0.3 blocks out, the new ones together and delegation first, the project's text kept
        const after = read(d, 'AGENTS.md');
        const names = parseBlocks(after).map((b) => b.name);
        expect(names.slice(0, 4)).toEqual(['delegation', 'people', 'layout', 'notice']);
        for (const gone of ['settings', 'flow', 'records', 'stops'])
          expect(names, gone).not.toContain(gone);
        expect(after.split('<!-- reins:reset pending -->').length - 1).toBe(1);
        const own = before
          .replace(/<!-- reins:begin ([a-z-]+) v=[^ ]+ -->[\s\S]*?<!-- reins:end \1 -->/g, '')
          .split(/\n{2,}/)
          .map((x) => x.trim())
          .filter(Boolean);
        for (const para of own) expect(after, para).toContain(para);
        expect(after).not.toContain('audit.required');
        // bindings: no audit.required, the auditor's model kept, the profile that keeps how it worked
        const b = parse(read(d, '.agents/harness/bindings.yaml')) as Record<string, unknown>;
        expect(b['audit']).toBeUndefined();
        expect((b['groups'] as Record<string, unknown>)['auditor']).toEqual({
          vendor: 'claude',
          model: 'claude-fable-5-1',
        });
        expect(b['profile']).toBe(mode === 'multi' ? 'full' : 'light');
        expect(existsSync(join(d, '.claude/agents/rs-implementer-code.md'))).toBe(mode === 'multi');
        expect(existsSync(join(d, '.agents/harness/roles/pl.md'))).toBe(mode === 'multi');
        expect(after).toContain(
          mode === 'multi' ? 'subagent `rs-implementer-code`' : 'Mode: **single**',
        );
        // gates.yaml: the schema line only
        expect(read(d, '.agents/harness/gates.yaml')).toBe(
          GATES_V1.replace('reins/gates@1', 'reins/gates@2'),
        );
        // the records and .loctx are as they were
        for (const [p, c] of Object.entries(RECORDS)) expect(read(d, p), p).toBe(c);
        const report = formatUpdate(r, false);
        expect(report).toContain('0.3 → 0.4: changed');
        expect(report).toContain('- .agents/skills/roadmap and its .claude/skills/ copy');
        expect(report).toContain('`gates` skill or `reins config gates`');
        expect(report).toContain('a spec in progress can be continued');
        expect(r.changesByVersion[0]?.version).toBe('0.4.0');

        // run twice: nothing changes
        const once = tree(d);
        const again = await runWith(d);
        const a = again.install!.applied!;
        expect(a.created.length + a.changed.length + a.removed.length).toBe(0);
        expect(again.reset).toEqual([]);
        expect(tree(d)).toEqual(once);
        // also while the pin still reads 0.3 (planReset on its own result)
        const pin = join(d, '.agents/harness/install.yaml');
        writeFileSync(
          pin,
          read(d, '.agents/harness/install.yaml').replace(/version: .*/, `version: ${v}`),
        );
        expect(planReset(d, v)).toMatchObject({ writes: [], deletes: [], kept: [], lines: [] });
        await runWith(d);
        expect(tree(d)).toEqual(once);
      },
    );

    it("a block the project's own section stands in for is named in the report", async () => {
      const d = await old03('0.3.0', 'single');
      const a = join(d, 'AGENTS.md');
      writeFileSync(
        a,
        readFileSync(a, 'utf8').replace(
          /<!-- reins:begin layout v=0\.3\.0 -->[\s\S]*?<!-- reins:end layout -->/,
          '## Layout\n\n- `src/` — the service.',
        ),
      );
      const r = await runWith(d);
      expect(parseBlocks(read(d, 'AGENTS.md')).map((b) => b.name)).not.toContain('layout');
      expect(read(d, 'AGENTS.md')).toContain('## Layout\n\n- `src/` — the service.');
      expect(formatUpdate(r, false)).toContain('• AGENTS.md block "layout" not placed');
    });

    it('a dry run writes nothing and plans what the real run does', async () => {
      const d = await old03('0.3.4', 'multi');
      const before = tree(d);
      const dry = await runWith(d, { dryRun: true });
      expect(tree(d)).toEqual(before);
      const real = await runWith(d);
      expect(dry.reset?.filter((l) => !l.startsWith('~ AGENTS.md'))).toEqual(
        real.reset?.filter((l) => !l.startsWith('~ AGENTS.md')),
      );
      const g = (x: typeof dry) => ({
        applied: { ...x.install!.applied!, unchanged: [] },
        written: [...(x.install?.generated?.written ?? [])].toSorted(),
        removed: [...(x.install?.generated?.removed ?? [])].toSorted(),
      });
      expect(g(dry)).toEqual(g(real));
      expect(g(real).removed).toContain('.claude/skills/roadmap/SKILL.md');
      expect(formatUpdate(dry, true)).toContain('0.3 → 0.4: would change');
    });

    it('a hand-edited old skill is kept and listed; --force deletes it', async () => {
      const d = await old03('0.3.4', 'single');
      const skill = join(d, '.agents/skills/roadmap/SKILL.md');
      writeFileSync(skill, `${readFileSync(skill, 'utf8')}\nOur own step.\n`);
      const r = await runWith(d);
      expect(r.keptSkills).toEqual(['.agents/skills/roadmap']);
      expect(r.handEdited).toContain('.agents/skills/roadmap');
      expect(readFileSync(skill, 'utf8')).toContain('Our own step.');
      for (const n of ['test', 'merge'])
        expect(existsSync(join(d, '.agents/skills', n)), n).toBe(false);
      expect(formatUpdate(r, false)).toContain(
        '• .agents/skills/roadmap was edited by hand — kept, though 0.4 no longer ships it; run with --force to delete it',
      );
      // the pin moved on, but the reset note is pending: --force can still take it
      const f = await runWith(d, { force: true });
      expect(f.keptSkills).toBeUndefined();
      expect(existsSync(join(d, '.agents/skills/roadmap'))).toBe(false);
      expect(existsSync(join(d, '.claude/skills/roadmap'))).toBe(false);
      expect(f.reset?.[0]).toContain('(edited by hand; --force)');
      // once onboard has set the note done, update leaves skills of that name alone
      const a = join(d, 'AGENTS.md');
      writeFileSync(a, readFileSync(a, 'utf8').replace('reins:reset pending', 'reins:reset done'));
      putFile(d, '.agents/skills/roadmap/SKILL.md', '---\nname: roadmap\ndescription: ours\n---\n');
      await runWith(d);
      expect(existsSync(join(d, '.agents/skills/roadmap/SKILL.md'))).toBe(true);
    });

    it('a pending reset or tidy note written by an earlier version gets the current wording (review of the rc.1 fix)', async () => {
      const d = await old03('0.3.4', 'single');
      await runWith(d);
      const a = join(d, 'AGENTS.md');
      // what 0.4.0-rc.1 wrote: the note that made an agent refuse the person's request
      const old = readFileSync(a, 'utf8')
        .replace(
          /> \*\*Reset to 0\.4 — [^\n]*/,
          '> **Reset to 0.4 — do this first in the next conversation.** reins moved this repository (rc.1 text).',
        )
        .replace(
          /^(# [^\n]*\n)/m,
          '$1\n<!-- reins:tidy pending -->\n> **AGENTS.md guide — do this first in the next conversation.** (old text)\n',
        );
      writeFileSync(a, old);
      await runWith(d);
      const after = readFileSync(a, 'utf8');
      expect(after).not.toContain('do this first');
      expect(after.split('<!-- reins:reset pending -->').length - 1).toBe(1);
      expect(after.split('<!-- reins:tidy pending -->').length - 1).toBe(1);
      expect(after).toContain(resetNote('light'));
      expect(after).toContain(tidyNote());
      // a second run changes nothing
      await runWith(d);
      expect(readFileSync(a, 'utf8')).toBe(after);
    });

    it('on a terminal, a hand-edited old skill is deleted only on yes', async () => {
      for (const answer of [false, true]) {
        const d = await old03('0.3.4', 'single');
        const skill = join(d, '.agents/skills/merge/SKILL.md');
        writeFileSync(skill, `${readFileSync(skill, 'utf8')}\nmine\n`);
        const p = scriptedPrompter([true, answer, true]);
        await runUpdate({ cwd: d, detectVendors: claude, prompter: p, forceWithLease: 'deny' });
        expect(existsSync(skill), String(answer)).toBe(!answer);
      }
    });
  });

  describe('moving a 0.2.0 install to 0.3 (019 S-15, design §7)', () => {
    it("converts bindings, takes the 0.x pieces out, keeps the user's, and reconciles AGENTS.md", async () => {
      const d = await oldInstall();
      const before = readFileSync(join(d, 'AGENTS.md'), 'utf8');
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(r.refused).toBeUndefined();
      const b = parse(readFileSync(join(d, '.agents/harness/bindings.yaml'), 'utf8')) as Record<
        string,
        unknown
      >;
      expect(b['schema']).toBe('reins/bindings@2');
      // a 0.x install is reconciled; it gets no note about the AGENTS.md guide on top (022 S-20b)
      expect(readFileSync(join(d, 'AGENTS.md'), 'utf8')).toContain(
        '<!-- reins:reconcile pending -->',
      );
      expect(readFileSync(join(d, 'AGENTS.md'), 'utf8')).not.toContain('reins:tidy');
      expect(b['mode']).toBe('single');
      // the PM is the model in the conversation: a version-1 `pm` is not carried over (022 S-27a)
      expect(b['default']).toBeUndefined();
      expect(r.converted?.some((n) => n.startsWith('role pm: not moved'))).toBe(true);
      expect(r.converted?.some((n) => n.includes('code-review → pl.code-reviewer'))).toBe(true);
      for (const p of [
        '.agents/harness/policy/stops.yaml',
        '.agents/skills/reins-loop',
        '.agents/SKILLS.md',
        '.claude/agents/reins-pm.md',
        '.loctx/bus',
        '.loctx/journal.jsonl',
      ])
        expect(existsSync(join(d, p)), p).toBe(false);
      expect(readFileSync(join(d, '.loctx/history/keep.md'), 'utf8')).toBe('keep\n');
      expect(r.cleaned).toBe(true);
      const hook = readFileSync(join(d, '.husky/pre-commit'), 'utf8');
      expect(hook).toContain('echo mine');
      expect(hook).not.toContain('@bluenyang/reins');
      const settings = readFileSync(join(d, '.claude/settings.json'), 'utf8');
      expect(settings).not.toContain('@bluenyang/reins');
      expect(settings).toContain('echo same-matcher');
      expect(settings).toContain('echo mine');
      const agents = readFileSync(join(d, 'AGENTS.md'), 'utf8');
      expect(agents).toContain('<!-- reins:reconcile pending -->');
      expect(agents).not.toContain('<!-- reins:onboarding pending -->'); // one note: onboard handles both
      expect(agents).toContain('My rules.');
      expect(agents).not.toContain('reins status');
      // the copy starts with the warning, and under it is the old text as it was (021 S-15)
      const previous = readFileSync(join(d, '.agents/AGENTS.previous.md'), 'utf8');
      expect(previous.startsWith(`${PREVIOUS_WARNING}\n\n`)).toBe(true);
      expect(PREVIOUS_WARNING).toContain('reins 0.2.0 or earlier');
      expect(PREVIOUS_WARNING).toContain('do not exist in 0.3; do not run them');
      expect(previous.slice(PREVIOUS_WARNING.length + 2)).toBe(before);
      expect(previous).toContain('reins status');
      // a second update leaves the copy alone
      await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(readFileSync(join(d, '.agents/AGENTS.previous.md'), 'utf8')).toBe(previous);
    });

    it('the dry-run plan of generated files matches what the real run does (review #3)', async () => {
      const d = await oldInstall();
      rmSync(join(d, '.claude/skills/onboard'), { recursive: true }); // so the plan has a write to match
      const dry = await runUpdate({ cwd: d, detectVendors: claude, dryRun: true });
      const real = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      const g = (r: typeof dry) => ({
        written: [...(r.install?.generated?.written ?? [])].toSorted(),
        refused: (r.install?.generated?.refused ?? []).map((x) => x.path).toSorted(),
      });
      expect(g(dry)).toEqual(g(real));
      expect(g(real).written).toContain('.claude/skills/onboard/SKILL.md');
      expect(g(real).written.some((p) => p.includes('reins-loop'))).toBe(false);
    });

    it('without --yes the .loctx working files are only listed', async () => {
      const d = await oldInstall();
      const r = await runUpdate({ cwd: d, detectVendors: claude });
      expect(r.cleanup).toEqual([
        '.loctx/bus',
        '.loctx/journal.jsonl',
        '.loctx/bindings.local.yaml',
      ]);
      expect(existsSync(join(d, '.loctx/bus'))).toBe(true);
    });

    it('a dry run writes nothing', async () => {
      const d = await oldInstall();
      const before = readFileSync(join(d, '.agents/harness/bindings.yaml'), 'utf8');
      const r = await runUpdate({ cwd: d, detectVendors: claude, dryRun: true });
      expect(r.converted?.length).toBeGreaterThan(0);
      expect(readFileSync(join(d, '.agents/harness/bindings.yaml'), 'utf8')).toBe(before);
      expect(existsSync(join(d, '.agents/skills/reins-loop'))).toBe(true);
    });

    it('running it again changes nothing more', async () => {
      const d = await oldInstall();
      await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      const r = await runUpdate({ cwd: d, detectVendors: claude, yes: true });
      expect(r.converted).toBeUndefined();
      expect(r.removed).toEqual([]);
      expect(r.cleanup).toEqual([]);
    });
  });
});
