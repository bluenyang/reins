import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configRunsGateScript, isGateCommand, runInstall } from '../src/commands/install.js';
import { parse } from 'yaml';
import { defaultsAsker } from '../src/lib/ask.js';
import { scriptedPrompter } from '../src/lib/prompter.js';
import { discoverGates } from '../src/lib/detect.js';

function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'reins-install-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(
    join(d, 'package.json'),
    JSON.stringify({
      scripts: {
        check: 'oxlint . && tsc --noEmit',
        lint: 'oxlint --fix .',
        test: 'vitest run',
        build: 'tsc',
      },
    }),
  );
  writeFileSync(join(d, 'pnpm-lock.yaml'), '');
  return d;
}
const onlyClaude = () => [
  { name: 'claude' as const, cli: 'claude', detected: true },
  { name: 'openai' as const, cli: 'codex', detected: false },
  { name: 'google' as const, cli: 'agy', detected: false },
  { name: 'cursor' as const, cli: 'cursor-agent', detected: false },
];

describe('gate discovery (design §5)', () => {
  it('prefers the aggregate check, drops mutating scripts, keeps test and build', () => {
    const g = discoverGates(repo());
    expect(g.gates.map((x) => `${x.name}=${x.cmd}`)).toEqual([
      'check=pnpm check',
      'test=pnpm test',
      'build=pnpm build',
    ]);
    expect(g.excluded.map((x) => x.name)).toEqual(['lint']);
  });
});

describe('.claude/memory (design §8)', () => {
  it('is left alone and drafted nowhere; a note points to the retro', async () => {
    const d = repo();
    mkdirSync(join(d, '.claude/memory'), { recursive: true });
    writeFileSync(join(d, '.claude/memory/a.md'), 'keep this\n');
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    expect(readFileSync(join(d, '.claude/memory/a.md'), 'utf8')).toBe('keep this\n');
    expect(existsSync(join(d, '.loctx/knowledge-proposals'))).toBe(false);
    expect(r.notes.some((n) => n.startsWith('.claude/memory found'))).toBe(true);
  });
});

describe('reins install (019, design §9)', () => {
  it('installs into a fresh repository in single mode, and a second run changes nothing', async () => {
    const d = repo();
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
      now: new Date(2026, 9, 25, 12, 0),
    });
    expect(r.refused).toBeUndefined();
    for (const p of [
      '.agents/harness/policy/common-red-lines.yaml',
      '.agents/harness/templates/audit.md',
      '.agents/harness/bindings.yaml',
      '.agents/harness/gates.yaml',
      '.agents/spec/.gitkeep',
      '.loctx/.gitignore',
      'CLAUDE.md',
    ])
      expect(existsSync(join(d, p)), p).toBe(true);
    expect(existsSync(join(d, '.agents/SKILLS.md'))).toBe(false);
    // light by default: no role files, no references, no rs-* agents (spec 025 R-8, D-5)
    expect(existsSync(join(d, '.agents/harness/roles'))).toBe(false);
    expect(existsSync(join(d, '.agents/skills/plan/references'))).toBe(false);
    expect(existsSync(join(d, '.claude/skills/plan/references'))).toBe(false);
    expect(existsSync(join(d, '.loctx/history'))).toBe(false); // install never writes history
    const agents = readFileSync(join(d, 'AGENTS.md'), 'utf8');
    // four blocks and the language one, delegation first (design §5, spec 025 R-2, R-9)
    expect([...agents.matchAll(/<!-- reins:begin ([a-z-]+) /g)].map((m) => m[1])).toEqual([
      'delegation',
      'people',
      'layout',
      'notice',
      'language',
    ]);
    for (const gone of ['settings', 'flow', 'records', 'stops'])
      expect(agents).not.toContain(`reins:begin ${gone}`);
    expect(agents).toContain(
      'merges every pull request (documents and records included), and releases (rc included)',
    );
    // what the stops block said about irreversible actions (024 S-27) is in the people block
    expect(agents).toContain('a force push to the default branch or a tag, deleting a tag');
    expect(existsSync(join(d, '.agents/intent'))).toBe(false);
    expect(existsSync(join(d, '.agents/audit'))).toBe(false);
    expect(agents).toContain('<!-- reins:onboarding pending -->');
    expect(agents).toContain('Mode: **single**');
    expect(agents).not.toMatch(/reins (check|gate|status|unit|approve|audit request)\b/);
    const bindings = readFileSync(join(d, '.agents/harness/bindings.yaml'), 'utf8');
    expect(bindings).toContain('schema: reins/bindings@2');
    expect(bindings).toContain('mode: single');
    expect(bindings).toContain('profile: light');
    expect(bindings).not.toMatch(/^audit:/m);
    expect(readFileSync(join(d, '.agents/harness/install.yaml'), 'utf8')).not.toMatch(/^tier:/m);
    expect(readFileSync(join(d, '.gitignore'), 'utf8')).toMatch(/^\.loctx\/$/m);
    const again = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    expect(again.applied?.created).toEqual([]);
    expect(again.applied?.changed).toEqual([]);
  });

  it('refuses over a 3rd/4th-generation harness and points to migrate', async () => {
    const d = repo();
    mkdirSync(join(d, '.claude/commands'), { recursive: true });
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    expect(r.refused).toMatch(/migrate/);
  });

  it('an onboarding marker set to done stays done', async () => {
    const d = repo();
    const opts = { mode: 'auto' as const, asker: defaultsAsker, cwd: d, detectVendors: onlyClaude };
    await runInstall(opts);
    const p = join(d, 'AGENTS.md');
    writeFileSync(
      p,
      readFileSync(p, 'utf8').replace('reins:onboarding pending', 'reins:onboarding done'),
    );
    await runInstall(opts);
    const text = readFileSync(p, 'utf8');
    expect(text).toContain('reins:onboarding done');
    expect(text).not.toContain('reins:onboarding pending');
  });
});

const lf = (t: string, stage: string) => configRunsGateScript([parse(t)], 'lefthook', stage);

const pc = (t: string, stage: string) => configRunsGateScript([parse(t)], 'pre-commit', stage);

/** A pre-commit config with one local gate hook, `extra` added to its entry. */
const hook = (extra: string) =>
  `repos:\n  - repo: local\n    hooks:\n      - { id: g, name: g, entry: sh .agents/harness/run-gates.sh pre-commit, language: system${extra} }\n`;

describe('hooks: the project gates in the project hook tool (019 S-3)', () => {
  it('proposes the gate commands, adds them to husky with --hooks, and never a reins line', async () => {
    const d = repo();
    mkdirSync(join(d, '.husky'), { recursive: true });
    writeFileSync(join(d, '.husky/pre-commit'), 'echo mine\n');
    const opts = { mode: 'auto' as const, asker: defaultsAsker, cwd: d, detectVendors: onlyClaude };
    const r = await runInstall(opts);
    expect(
      r.notes.some(
        (n) =>
          n.startsWith('hook proposal (husky)') &&
          n.includes('`sh .agents/harness/run-gates.sh pre-commit`') &&
          n.includes('`sh .agents/harness/run-gates.sh pre-push`'),
      ),
    ).toBe(true);
    expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toBe('echo mine\n');
    await runInstall({ ...opts, hooks: true });
    // one line per stage, whatever the gates are (021 S-11)
    expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toBe(
      'echo mine\n# reins:begin hooks\nsh .agents/harness/run-gates.sh pre-commit\n# reins:end hooks\n',
    );
    expect(readFileSync(join(d, '.husky/pre-push'), 'utf8')).toBe(
      '# reins:begin hooks\nsh .agents/harness/run-gates.sh pre-push\n# reins:end hooks\n',
    );
    // the script reads gates.yaml when it runs and never runs reins (024 S-15)
    const script = readFileSync(join(d, '.agents/harness/run-gates.sh'), 'utf8');
    expect(script).toContain('gates=.agents/harness/gates.yaml');
    expect(readFileSync(join(d, '.agents/harness/gates.yaml'), 'utf8')).toContain(
      'cmd: pnpm check',
    );
    const runs = script.split('\n').filter((l) => !l.startsWith('#'));
    expect(runs.join('\n')).not.toMatch(/npx|@bluenyang|\breins\b/);
  });

  it('a husky file that already runs the gate script is not proposed or added to (024 S-19, V-7)', async () => {
    const opts = { mode: 'auto' as const, asker: defaultsAsker, detectVendors: onlyClaude };
    for (const line of [
      'sh .agents/harness/run-gates.sh pre-commit',
      'sh ./.agents/harness/run-gates.sh pre-commit',
      "sh '.agents/harness/run-gates.sh' pre-commit",
      'sh ".agents/harness/run-gates.sh" pre-commit',
      '   sh  .agents/harness/run-gates.sh   pre-commit  ',
    ]) {
      const d = repo();
      mkdirSync(join(d, '.husky'), { recursive: true });
      const pre = `echo mine\n${line}\n`;
      writeFileSync(join(d, '.husky/pre-commit'), pre);
      writeFileSync(join(d, '.husky/pre-push'), 'sh .agents/harness/run-gates.sh pre-push\n');
      const r = await runInstall({ ...opts, cwd: d });
      expect(r.notes.some((n) => n.startsWith('hook proposal (husky)'))).toBe(false);
      await runInstall({ ...opts, cwd: d, hooks: true });
      expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toBe(pre);
      expect(readFileSync(join(d, '.husky/pre-push'), 'utf8')).toBe(
        'sh .agents/harness/run-gates.sh pre-push\n',
      );
    }
    // a commented line, or the other stage's line, does not count
    for (const pre of [
      '# sh .agents/harness/run-gates.sh pre-commit\n',
      'sh .agents/harness/run-gates.sh pre-push\n',
    ]) {
      const d = repo();
      mkdirSync(join(d, '.husky'), { recursive: true });
      writeFileSync(join(d, '.husky/pre-commit'), pre);
      const r = await runInstall({ ...opts, cwd: d });
      expect(r.notes.some((n) => n.startsWith('hook proposal (husky)'))).toBe(true);
      await runInstall({ ...opts, cwd: d, hooks: true });
      expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toBe(
        `${pre}# reins:begin hooks\nsh .agents/harness/run-gates.sh pre-commit\n# reins:end hooks\n`,
      );
    }
  });

  it.each([
    ['lefthook', 'lefthook.yml', 'run: sh .agents/harness/run-gates.sh pre-commit'],
    [
      'pre-commit',
      '.pre-commit-config.yaml',
      'entry: sh .agents/harness/run-gates.sh pre-commit, language: system, pass_filenames: false',
    ],
  ])('%s: proposes the line in its form and leaves its config alone', async (tool, file, line) => {
    const d = repo();
    writeFileSync(join(d, file), '# mine\n');
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
      hooks: true,
    });
    const note = r.notes.find((n) => n.startsWith(`hook proposal (${tool})`));
    expect(note).toContain(line);
    expect(note).toContain('sh .agents/harness/run-gates.sh pre-push');
    expect(readFileSync(join(d, file), 'utf8')).toBe('# mine\n');
    expect(existsSync(join(d, '.agents/harness/run-gates.sh'))).toBe(true);
  });

  it.each([
    [
      'lefthook',
      'lefthook.yml',
      'pre-commit:\n  jobs:\n    - name: gates\n      run: sh .agents/harness/run-gates.sh pre-commit\npre-push:\n  jobs:\n    - name: gates\n      run: sh .agents/harness/run-gates.sh pre-push\n',
    ],
    [
      'lefthook',
      'lefthook.yml',
      'pre-commit:\n  commands:\n    gates: { run: "sh ./.agents/harness/run-gates.sh pre-commit" }\npre-push:\n  commands:\n    gates: { run: "sh ./.agents/harness/run-gates.sh pre-push" }\n',
    ],
    [
      'pre-commit',
      '.pre-commit-config.yaml',
      'repos:\n  - repo: local\n    hooks:\n      - { id: g, name: g, entry: sh .agents/harness/run-gates.sh pre-commit, language: system }\n      - { id: p, name: p, entry: sh .agents/harness/run-gates.sh pre-push, language: system, stages: [pre-push] }\n',
    ],
  ])(
    '%s: a config that already runs the gate script is not proposed it again (0.3.4-rc.2)',
    async (tool, file, text) => {
      const d = repo();
      writeFileSync(join(d, file), text);
      const r = await runInstall({
        mode: 'auto',
        asker: defaultsAsker,
        cwd: d,
        detectVendors: onlyClaude,
      });
      expect(r.notes.some((n) => n.startsWith(`hook proposal (${tool})`))).toBe(false);
      expect(readFileSync(join(d, file), 'utf8')).toBe(text);
      // one stage only: only the other one is proposed
      const e = repo();
      const oneStage =
        tool === 'lefthook'
          ? 'pre-commit:\n  jobs:\n    - run: sh .agents/harness/run-gates.sh pre-commit\n'
          : 'repos:\n  - repo: local\n    hooks:\n      - { id: g, name: g, entry: sh .agents/harness/run-gates.sh pre-commit, language: system, stages: [pre-commit] }\n';
      writeFileSync(join(e, file), oneStage);
      const one = await runInstall({
        mode: 'auto',
        asker: defaultsAsker,
        cwd: e,
        detectVendors: onlyClaude,
      });
      const note = one.notes.find((n) => n.startsWith(`hook proposal (${tool})`))!;
      expect(note).toContain('sh .agents/harness/run-gates.sh pre-push');
      expect(note).not.toContain('sh .agents/harness/run-gates.sh pre-commit');
    },
  );

  it('only a parsed command at its own stage counts (0.3.4-rc.2, review 9)', () => {
    // a comment after the command, or a name holding it, does not run it
    expect(
      lf(
        'pre-commit:\n  commands:\n    t:\n      run: npm test # sh .agents/harness/run-gates.sh pre-commit\n',
        'pre-commit',
      ),
    ).toBe(false);
    expect(
      lf(
        'pre-commit:\n  jobs:\n    - name: sh .agents/harness/run-gates.sh pre-commit\n      run: npm test\n',
        'pre-commit',
      ),
    ).toBe(false);
    // the line under the other hook is not this stage's
    expect(
      lf(
        'pre-push:\n  jobs:\n    - run: sh .agents/harness/run-gates.sh pre-commit\n',
        'pre-commit',
      ),
    ).toBe(false);
    // a folded value is read as YAML reads it; a job group too
    expect(
      lf(
        'pre-commit:\n  jobs:\n    - run: >-\n        sh .agents/harness/run-gates.sh\n        pre-commit\n',
        'pre-commit',
      ),
    ).toBe(true);
    expect(
      lf(
        'pre-commit:\n  jobs:\n    - group:\n        jobs:\n          - run: sh .agents/harness/run-gates.sh pre-commit\n',
        'pre-commit',
      ),
    ).toBe(true);
    // pre-commit: stages, default_stages, the old stage names
    expect(pc(hook(''), 'pre-commit')).toBe(true);
    expect(pc(hook(', stages: [manual]'), 'pre-commit')).toBe(false);
    expect(pc(hook(', stages: [commit]'), 'pre-commit')).toBe(true);
    expect(pc(`default_stages: [pre-push]\n${hook('')}`, 'pre-commit')).toBe(false);
    expect(isGateCommand('sh "./.agents/harness/run-gates.sh" pre-push', 'pre-push')).toBe(true);
    expect(isGateCommand('sh .agents/harness/run-gates.sh pre-pushx', 'pre-push')).toBe(false);
    // a literal block keeps its newline: two commands, the script gets no stage (review 10)
    expect(
      lf(
        'pre-commit:\n  jobs:\n    - run: |-\n        sh .agents/harness/run-gates.sh\n        pre-commit\n',
        'pre-commit',
      ),
    ).toBe(false);
  });

  it('the pre-commit proposal names the stage of each hook (review 9)', async () => {
    const d = repo();
    writeFileSync(join(d, '.pre-commit-config.yaml'), 'repos: []\n');
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    const note = r.notes.find((n) => n.startsWith('hook proposal (pre-commit)'))!;
    expect(note).toContain(
      'entry: sh .agents/harness/run-gates.sh pre-commit, language: system, pass_filenames: false, stages: [pre-commit]',
    );
    expect(note).toContain('stages: [pre-push]');
  });

  it('with no required gate the script is still written, but no hook line (024 S-17)', async () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-nogate-'));
    execFileSync('git', ['init', '-q'], { cwd: d });
    mkdirSync(join(d, '.husky'), { recursive: true });
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
      hooks: true,
    });
    // the script is written all the same (024 S-17); only the hook line waits for a required gate
    expect(existsSync(join(d, '.agents/harness/run-gates.sh'))).toBe(true);
    expect(existsSync(join(d, '.husky/pre-commit'))).toBe(false);
    expect(r.notes.some((n) => n.includes('run-gates.sh'))).toBe(false);
  });

  it('on a terminal it asks before adding the hooks', async () => {
    const d = repo();
    mkdirSync(join(d, '.husky'), { recursive: true });
    const p = scriptedPrompter([true, true]);
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
      confirmHooks: p,
    });
    // the hooks, then force push with lease (024 S-26a)
    expect(p.asked.map((q) => q.kind)).toEqual(['confirm', 'confirm']);
    expect(p.asked[0]!.message).toContain('sh .agents/harness/run-gates.sh <stage>');
    expect(readFileSync(join(d, '.husky/pre-commit'), 'utf8')).toContain(
      'sh .agents/harness/run-gates.sh pre-commit',
    );
  });

  it('without a hook tool, onboarding asks for one', async () => {
    const d = repo();
    const r = await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    expect(readFileSync(join(d, 'AGENTS.md'), 'utf8')).toContain('which hook tool runs the gates');
    // the script is there all the same, so the tool chosen later needs one line (021 S-11)
    expect(existsSync(join(d, '.agents/harness/run-gates.sh'))).toBe(true);
    expect(
      r.notes.some(
        (n) => n.startsWith('no hook tool found') && n.includes('run-gates.sh pre-commit'),
      ),
    ).toBe(true);
  });
});

describe('re-running install keeps what the project owns', () => {
  it('does not reset customised bindings or gates', async () => {
    const d = repo();
    const opts = {
      mode: 'auto' as const,
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    };
    await runInstall(opts);
    const b = join(d, '.agents/harness/bindings.yaml');
    const g = join(d, '.agents/harness/gates.yaml');
    writeFileSync(
      b,
      `${readFileSync(b, 'utf8')}groups:\n  auditor: { vendor: claude, model: claude-fable-5-1 }\n`,
    );
    writeFileSync(g, readFileSync(g, 'utf8').replace('cmd: pnpm check', 'cmd: pnpm check:all'));
    const again = await runInstall(opts);
    expect(readFileSync(b, 'utf8')).toContain('model: claude-fable-5-1');
    expect(readFileSync(g, 'utf8')).toContain('cmd: pnpm check:all');
    expect(
      again.applied?.changed.filter((p) => p.endsWith('bindings.yaml') || p.endsWith('gates.yaml')),
    ).toEqual([]);
    // the gate script does not depend on the gates (024 S-17): neither rewritten nor new
    expect(again.applied?.changed).not.toContain('.agents/harness/run-gates.sh');
    expect(again.applied?.created).not.toContain('.agents/harness/run-gates.sh');
  });
});

describe('skill entry points (design §6)', () => {
  it('installs the packaged skills (not the plugin-only one) and copies them for Claude Code', async () => {
    const d = repo();
    const opts = {
      mode: 'auto' as const,
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    };
    await runInstall(opts);
    const shipped = readdirSync('skills').filter((s) => s !== 'reins-setup');
    expect(shipped.length).toBeGreaterThan(0);
    for (const s of shipped) {
      const src = readFileSync(join(d, `.agents/skills/${s}/SKILL.md`), 'utf8');
      expect(readFileSync(join(d, `.claude/skills/${s}/SKILL.md`), 'utf8')).toBe(src);
    }
    expect(existsSync(join(d, '.agents/skills/reins-setup'))).toBe(false);
    // a project's own skill is copied too
    mkdirSync(join(d, '.agents/skills/deploy-docs'), { recursive: true });
    writeFileSync(
      join(d, '.agents/skills/deploy-docs/SKILL.md'),
      '---\nname: deploy-docs\ndescription: Publish the docs site. Use on release.\n---\n# x\n',
    );
    await runInstall(opts);
    expect(existsSync(join(d, '.claude/skills/deploy-docs/SKILL.md'))).toBe(true);
  });
});

const opts = (d: string, profile?: 'light' | 'full') => ({
  mode: 'auto' as const,
  asker: defaultsAsker,
  cwd: d,
  detectVendors: onlyClaude,
  ...(profile ? { profile } : {}),
});

/** Every file under a folder of the repository, relative to it. */
const files = (d: string, dir: string): string[] =>
  existsSync(join(d, dir))
    ? readdirSync(join(d, dir), { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        // the same on Windows: readdirSync names folders with \\ there
        .map((e) =>
          join(e.parentPath, e.name)
            .slice(join(d, dir).length + 1)
            .replaceAll('\\', '/'),
        )
        .toSorted()
    : [];

describe('the two profiles (spec 025 R-8, D-5)', () => {
  it('light copies the skill bodies only; full adds references and role files, same bodies', async () => {
    const light = repo();
    const full = repo();
    await runInstall(opts(light));
    await runInstall(opts(full, 'full'));
    const refs = (d: string) =>
      files(d, '.agents/skills').filter((f) => f.includes('/references/'));
    expect(refs(light)).toEqual([]);
    expect(refs(full)).toEqual([
      'implement/references/procedure.md',
      'intent/references/procedure.md',
      'plan/references/procedure.md',
      'review/references/procedure.md',
      'spec/references/procedure.md',
    ]);
    // the copy for Claude Code follows the same profile
    expect(files(full, '.claude/skills')).toEqual(files(full, '.agents/skills'));
    expect(files(light, '.claude/skills')).toEqual(files(light, '.agents/skills'));
    for (const f of files(light, '.agents/skills'))
      expect(readFileSync(join(light, '.agents/skills', f), 'utf8'), f).toBe(
        readFileSync(join(full, '.agents/skills', f), 'utf8'),
      );
    expect(files(light, '.agents/harness/roles')).toEqual([]);
    expect(files(full, '.agents/harness/roles')).toContain('executor.md');
    expect(readFileSync(join(full, '.agents/harness/bindings.yaml'), 'utf8')).toContain(
      'profile: full',
    );
  });

  it('an existing bindings file keeps its profile; --profile says how to change it', async () => {
    const d = repo();
    await runInstall(opts(d));
    const r = await runInstall(opts(d, 'full'));
    expect(r.notes.join('\n')).toContain('profile stays light (bindings.yaml)');
    expect(files(d, '.agents/harness/roles')).toEqual([]);
  });
});

describe('install.yaml pins the CLI (0.1.3 rc.3)', () => {
  it('records the package version as cli next to the harness version', async () => {
    const d = repo();
    await runInstall({
      mode: 'auto',
      asker: defaultsAsker,
      cwd: d,
      detectVendors: onlyClaude,
    });
    const pin = readFileSync(join(d, '.agents/harness/install.yaml'), 'utf8');
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(pin).toContain(`cli: ${pkg.version}`);
    expect(pin).toMatch(/^version: \d+\.\d+\.\d+$/m);
  });
});
