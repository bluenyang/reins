import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Intent 019 V-1 and V-2: what reins installs never runs reins, and works without reins or a network.
 * Runs the built CLI (`test/e2e/build.ts` builds it first).
 */

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');
const CLI = join(ROOT, 'cli', 'dist', 'reins.js');
const dirs: string[] = [];

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: ['ignore', 'ignore', 'ignore'],
  });

function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'reins-only-'));
  dirs.push(d);
  git(d, 'init', '-q');
  writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { check: 'node -e 0' } }));
  mkdirSync(join(d, '.husky'));
  return d;
}

const reins = (cwd: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, REINS_NO_VENDOR_SPAWN: '1' },
  });
  expect(r.status, `${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout;
};

function files(root: string, dir = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(root, dir))) {
    if (e === '.git') continue;
    const rel = dir ? `${dir}/${e}` : e;
    if (statSync(join(root, rel)).isDirectory()) out.push(...files(root, rel));
    else out.push(rel);
  }
  return out;
}

/** A line that runs reins: npx of the package, the built bin, or a work-time subcommand. */
const RUNS_REINS =
  /npx[^\n]*@bluenyang\/reins|node [^\s]*reins\.js|(^|[\s`(])reins (check|gate|new|status|metrics|retro|knowledge|unit|approve|audit|hook|dispatch|recall)\b/m;

/** Generated text may tell a person which command to run in a terminal; the harness changelog is history. */
const PEOPLE_ONLY = new Set(['.agents/harness/CHANGELOG.md']);

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('what reins installs never runs reins (019 V-1)', () => {
  for (const mode of ['single', 'multi'] as const)
    it(`${mode}: no generated file runs reins; hooks run the project's gates`, () => {
      const d = repo();
      reins(d, 'install', '--mode', 'auto', '--hooks');
      if (mode === 'multi')
        reins(
          d,
          'config',
          'bindings',
          '--mode',
          'multi',
          '--set',
          'implementer=claude-sonnet-5-5',
          'executor=claude-haiku-5-5',
          '--models',
          'pl=claude-sonnet-5-5,openai:gpt-6.1-terra',
          'advisor=claude-fable-5-1,openai:gpt-6.1-sol',
        );
      // a personal setting that delegates differently writes the personal table (020 V-2)
      reins(
        d,
        'config',
        'bindings',
        '--local',
        '--mode',
        'multi',
        '--set',
        'pl.doc-reviewer=openai:gpt-6.1-sol',
      );
      expect(existsSync(join(d, '.loctx/delegation.local.md'))).toBe(true);
      const offenders = () =>
        files(d)
          .filter((f) => !PEOPLE_ONLY.has(f))
          .filter((f) => RUNS_REINS.test(readFileSync(join(d, f), 'utf8')));
      expect(offenders()).toEqual([]);
      // and after an update over it
      reins(d, 'update', '--yes');
      expect(offenders()).toEqual([]);
      expect(existsSync(join(d, '.loctx/delegation.local.md'))).toBe(true);
      const hook = readFileSync(join(d, '.husky/pre-commit'), 'utf8');
      expect(hook).toContain('sh .agents/harness/run-gates.sh pre-commit');
      // the script reads gates.yaml when it runs (024 S-15)
      expect(readFileSync(join(d, '.agents/harness/run-gates.sh'), 'utf8')).toContain(
        'gates=.agents/harness/gates.yaml',
      );
      expect(readFileSync(join(d, '.agents/harness/gates.yaml'), 'utf8')).toContain(
        'npm run check',
      );
    });
});

/** Where a tool is on this machine's own PATH. */
const where = (tool: string) =>
  execFileSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();

describe('reins config gates --refresh from the command line (021 V-10)', () => {
  it('reports, applies what is named, and refuses an unknown name with exit 1', () => {
    const d = repo();
    reins(d, 'install', '--mode', 'auto');
    // 024 S-11: every gate with its state, and the same list in .loctx
    expect(reins(d, 'config', 'gates', '--refresh')).toMatch(/^applied\s+check  npm run check/m);
    expect(existsSync(join(d, '.loctx/gates-refresh.md'))).toBe(true);
    writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { verify: 'node -e 0' } }));
    const gates = () => readFileSync(join(d, '.agents/harness/gates.yaml'), 'utf8');
    const before = gates();
    const report = reins(d, 'config', 'gates', '--refresh');
    expect(report).toMatch(/applied, another command\s+check  npm run check → npm run verify/);
    expect(report).toContain('nothing written — apply with: reins config gates --refresh --apply');
    expect(gates()).toBe(before);
    const bad = spawnSync(
      process.execPath,
      [CLI, 'config', 'gates', '--refresh', '--apply', 'nope'],
      {
        cwd: d,
        encoding: 'utf8',
      },
    );
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('nothing to apply under: nope');
    expect(gates()).toBe(before);
    // `all` only adds; replacing the check is asked for by name (024 S-13)
    expect(reins(d, 'config', 'gates', '--refresh', '--apply', 'all')).toContain('nothing written');
    expect(reins(d, 'config', 'gates', '--refresh', '--apply', 'check')).toContain(
      'applied: replace check',
    );
    expect(gates()).toContain('npm run verify');
    // the script is not rewritten: it reads gates.yaml when it runs (024 S-17)
    expect(readFileSync(join(d, '.agents/harness/run-gates.sh'), 'utf8')).not.toContain(
      'npm run verify',
    );
    const json = JSON.parse(reins(d, 'config', 'gates', '--refresh', '--json')) as {
      rows: { state: string; name: string }[];
    };
    expect(json.rows).toEqual([expect.objectContaining({ state: 'applied', name: 'check' })]);
  });

  it('sets areas and stages without a screen, and refuses an unknown area with exit 1 (spec 025 R-5)', () => {
    const d = repo();
    reins(d, 'install', '--mode', 'auto');
    const gates = () => readFileSync(join(d, '.agents/harness/gates.yaml'), 'utf8');
    const out = reins(
      d,
      'config',
      'gates',
      '--define-area',
      'cli=cli/**,package.json',
      '--area',
      'check=cli',
      '--on',
      'check=pre-push',
    );
    expect(out).toContain('set areas of check: cli');
    expect(out).toContain('set on of check: pre-push');
    expect(gates()).toContain('schema: reins/gates@2');
    expect(gates()).toMatch(/\n {2}cli:\n {4}- cli\/\*\*\n {4}- package\.json\n/);
    const before = gates();
    const bad = spawnSync(process.execPath, [CLI, 'config', 'gates', '--area', 'check=web'], {
      cwd: d,
      encoding: 'utf8',
    });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('no area web');
    expect(gates()).toBe(before);
    expect(reins(d, 'config', 'gates', '--refresh')).toMatch(
      /check  npm run check .*\[areas: cli\]/,
    );
  });
});

describe('the installed harness works without reins and without a network (019 V-2)', () => {
  // a POSIX shell with a narrowed PATH; Windows runners are covered by V-1
  it.skipIf(process.platform === 'win32')(
    'a commit through the installed hook runs with reins off PATH and an unreachable npm registry',
    () => {
      const d = repo();
      reins(d, 'install', '--mode', 'auto', '--hooks');
      // The only directory on PATH is an empty one holding just what the test, the installed hook and the gate
      // script run — never node's own directory or a system one, where a global reins may sit (021 S-29).
      const bin = mkdtempSync(join(tmpdir(), 'reins-bin-'));
      dirs.push(bin);
      const tools: Record<string, string> = {
        node: process.execPath,
        npm: join(process.execPath, '..', 'npm'),
      };
      // awk reads gates.yaml in the gate script (024 S-16)
      for (const tool of ['git', 'sh', 'tee', 'date', 'mkdir', 'cat', 'rm', 'tail', 'awk'])
        tools[tool] = where(tool);
      for (const [tool, real] of Object.entries(tools)) {
        expect(existsSync(real), `${tool} at ${real}`).toBe(true);
        // a wrapper, not a link: multi-call binaries and shims keep working under their own path
        writeFileSync(join(bin, tool), `#!/bin/sh\nexec '${real.replaceAll("'", "'\\''")}' "$@"\n`);
        chmodSync(join(bin, tool), 0o755);
      }
      const env = {
        PATH: bin,
        HOME: bin,
        npm_config_registry: 'http://127.0.0.1:9',
        npm_config_offline: 'true',
      };
      expect(env.PATH.split(delimiter)).toEqual([bin]);
      expect(readdirSync(bin).toSorted()).toEqual(Object.keys(tools).toSorted());
      // reins is really not reachable from this environment
      expect(spawnSync('sh', ['-c', 'command -v reins'], { cwd: d, env }).status).not.toBe(0);
      expect(
        spawnSync('sh', ['-c', 'npm view @bluenyang/reins version'], {
          cwd: d,
          env,
          encoding: 'utf8',
        }).status,
      ).not.toBe(0);
      // the installed husky file runs as a real git hook (what husky's own wrapper does)
      mkdirSync(join(d, '.githooks'));
      writeFileSync(join(d, '.githooks/pre-commit'), '#!/bin/sh\nset -e\n. ./.husky/pre-commit\n');
      chmodSync(join(d, '.githooks/pre-commit'), 0o755);
      git(d, 'config', 'core.hooksPath', '.githooks');
      git(d, 'add', '-A');
      const c = spawnSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'installed'],
        { cwd: d, env, encoding: 'utf8' },
      );
      expect(c.status, c.stderr).toBe(0);
      // a failing gate stops the commit: the hook really ran
      writeFileSync(
        join(d, 'package.json'),
        JSON.stringify({ scripts: { check: 'node -e "process.exit(3)"' } }),
      );
      git(d, 'add', '-A');
      const f = spawnSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'broken'],
        { cwd: d, env, encoding: 'utf8' },
      );
      expect(f.status).not.toBe(0);
      expect(spawnSync('git', ['log', '--oneline'], { cwd: d, encoding: 'utf8' }).stdout).toContain(
        'installed',
      );
    },
  );
});
