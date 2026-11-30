import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  rmSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildGates } from '../src/commands/install.js';
import {
  areaRegExp,
  GATE_AWK,
  GATE_LOGS,
  GATE_SCRIPT,
  gatePlan,
  renderGateScript,
  requiredGates,
} from '../src/lib/gate-script.js';
import { validateSkillFile } from '../src/lib/skills.js';

/**
 * Spec 021 V-4: the gate script, run for real in temporary repositories — as a git hook and by hand.
 * The gates are `node -e …` so the same commands run on every platform.
 */

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

/** `git commit` that reports instead of throwing, so a refused commit can be asserted. */
const commit = (cwd: string, ...args: string[]) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', ...args], {
    cwd,
    encoding: 'utf8',
  });

const PASS = `node -e "console.log('gate one ok')"`;
const FAIL = `node -e "console.log('gate one broke'); process.exit(3)"`;
const SECOND = `node -e "console.log('gate two ran')"`;

/** gates.yaml for these commands, as reins writes it (024 S-16): one gate per command, in order. */
const gatesYaml = (cmds: string[]): string =>
  `# discovered by reins install\n${stringify(
    {
      schema: 'reins/gates@1',
      gates: Object.fromEntries(cmds.map((cmd, i) => [`g${i + 1}`, { cmd, from: 'package.json' }])),
      order: cmds.map((_, i) => `g${i + 1}`),
      mutating_forbidden: true,
    },
    { lineWidth: 0 },
  )}`;

/** A repository with one commit, gates.yaml for these gates, the script, and it wired as pre-commit and pre-push hooks. */
function repo(cmds: string[], yamlText = gatesYaml(cmds)): string {
  const d = mkdtempSync(join(tmpdir(), 'reins-gates-'));
  git(d, 'init', '-q');
  writeFileSync(join(d, '.gitignore'), '.loctx/\n');
  writeFileSync(join(d, 'a.txt'), 'a\n');
  writeFileSync(join(d, 'b.txt'), 'b\n');
  mkdirSync(join(d, '.agents/harness'), { recursive: true });
  writeFileSync(join(d, GATE_SCRIPT), renderGateScript());
  writeFileSync(join(d, '.agents/harness/gates.yaml'), yamlText);
  // the hooks are committed too: an untracked file would make every run "dirty"
  mkdirSync(join(d, '.githooks'));
  for (const stage of ['pre-commit', 'pre-push']) {
    writeFileSync(join(d, '.githooks', stage), `#!/bin/sh\nsh ${GATE_SCRIPT} ${stage}\n`);
    chmodSync(join(d, '.githooks', stage), 0o755);
  }
  git(d, 'add', '-A');
  git(d, 'commit', '-q', '-m', 'first');
  git(d, 'config', 'core.hooksPath', '.githooks');
  return d;
}

const tree = (d: string, rev = 'HEAD') => git(d, 'rev-parse', `${rev}^{tree}`);
const logs = (d: string) =>
  existsSync(join(d, GATE_LOGS)) ? readdirSync(join(d, GATE_LOGS)).toSorted() : [];
const log = (d: string, t: string) => readFileSync(join(d, GATE_LOGS, `${t}.log`), 'utf8');
const headers = (text: string) => text.split('\n').filter((l) => l.startsWith('== '));
const run = (d: string, stage: string) =>
  spawnSync('sh', [GATE_SCRIPT, stage], { cwd: d, encoding: 'utf8' });
const read = (d: string, p: string) => readFileSync(join(d, p), 'utf8');

describe('the gate script keeps the output of the project gates (021 S-9, S-10)', () => {
  it('(a) a passing commit leaves a log named after its tree, with the output and exit 0', () => {
    const d = repo([PASS]);
    writeFileSync(join(d, 'a.txt'), 'a2\n');
    git(d, 'add', '-A');
    const c = commit(d, '-m', 'second');
    expect(c.status, c.stderr).toBe(0);
    // the hook's output still reaches the terminal
    expect(c.stdout + c.stderr).toContain('gate one ok');
    expect(logs(d)).toEqual([`${tree(d)}.log`]);
    const text = log(d, tree(d));
    expect(headers(text)).toHaveLength(1);
    expect(headers(text)[0]).toMatch(
      /^== \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ stage: pre-commit worktree: clean$/,
    );
    expect(text).toContain(`$ ${PASS}\n`);
    expect(text).toContain('gate one ok');
    expect(text.trimEnd().split('\n').at(-1)).toBe('exit: 0');
  });

  it('(b, d) a failing gate stops the commit with its exit code, and the next gate does not run', () => {
    const d = repo([FAIL, SECOND]);
    const before = git(d, 'rev-parse', 'HEAD');
    writeFileSync(join(d, 'a.txt'), 'a2\n');
    git(d, 'add', '-A');
    const staged = git(d, 'write-tree');
    const c = commit(d, '-m', 'broken');
    expect(c.status).not.toBe(0);
    expect(git(d, 'rev-parse', 'HEAD')).toBe(before);
    const text = log(d, staged);
    expect(text).toContain('gate one broke');
    expect(text).not.toContain('gate two ran');
    expect(text.trimEnd().split('\n').at(-1)).toBe('exit: 3');
    // run by hand, the script returns the gate's own code
    expect(run(d, 'pre-commit').status).toBe(3);
  });

  it('(c, f2) commit -a and a commit of named paths are logged under the tree of that commit', () => {
    const d = repo([PASS]);
    // -a: nothing staged beforehand; git prepares the index for this commit only
    writeFileSync(join(d, 'a.txt'), 'a2\n');
    expect(commit(d, '-a', '-m', 'all').status).toBe(0);
    expect(logs(d)).toContain(`${tree(d)}.log`);
    expect(headers(log(d, tree(d)))[0]).toContain('worktree: clean');
    // named path: a.txt is changed too but stays out of the commit, so the work tree is not that tree
    writeFileSync(join(d, 'a.txt'), 'a3\n');
    writeFileSync(join(d, 'b.txt'), 'b2\n');
    expect(commit(d, 'b.txt', '-m', 'only b').status).toBe(0);
    expect(git(d, 'show', '--stat', '--format=', 'HEAD')).not.toContain('a.txt');
    expect(headers(log(d, tree(d)))[0]).toContain('worktree: dirty');
    // partly staged: the same
    writeFileSync(join(d, 'b.txt'), 'b3\n');
    git(d, 'add', 'b.txt');
    expect(commit(d, '-m', 'staged b').status).toBe(0);
    expect(headers(log(d, tree(d)))[0]).toContain('worktree: dirty');
  });

  it('(e) any other stage checks HEAD, and (f3) a second run of the same tree is appended', () => {
    const d = repo([PASS]);
    expect(run(d, 'pre-push').status).toBe(0);
    expect(run(d, 'audit').status).toBe(0);
    expect(logs(d)).toEqual([`${tree(d)}.log`]);
    const hs = headers(log(d, tree(d)));
    expect(hs.map((h) => /stage: (\S+)/.exec(h)![1])).toEqual(['pre-push', 'audit']);
    expect(log(d, tree(d)).match(/^exit: 0$/gm)).toHaveLength(2);
    // a work tree that is not HEAD says so
    writeFileSync(join(d, 'a.txt'), 'changed\n');
    run(d, 'audit');
    expect(headers(log(d, tree(d))).at(-1)).toContain('worktree: dirty');
  });

  it('a file git neither tracks nor ignores makes the run dirty, in every stage (review)', () => {
    const d = repo([PASS]);
    writeFileSync(join(d, 'untracked.txt'), 'could change what the gates see\n');
    run(d, 'audit');
    expect(headers(log(d, tree(d))).at(-1)).toContain('stage: audit worktree: dirty');
    // committing something else leaves it out of the tree that is logged
    writeFileSync(join(d, 'a.txt'), 'a2\n');
    git(d, 'add', 'a.txt');
    expect(commit(d, '-m', 'a only').status).toBe(0);
    expect(headers(log(d, tree(d)))[0]).toContain('stage: pre-commit worktree: dirty');
    // an ignored file does not count (the logs themselves are ignored)
    execFileSync('git', ['clean', '-fdq'], { cwd: d });
    run(d, 'audit');
    expect(headers(log(d, tree(d))).at(-1)).toContain('stage: audit worktree: clean');
  });

  it('output without a final newline does not run into the next record (review)', () => {
    const d = repo([`node -e "process.stdout.write('no newline')"`, SECOND]);
    expect(run(d, 'manual').status).toBe(0);
    const lines = log(d, tree(d)).trimEnd().split('\n');
    expect(lines).toContain('no newline');
    expect(lines).toContain(`$ ${SECOND}`);
    expect(lines.at(-1)).toBe('exit: 0');
    const one = repo([`node -e "process.stdout.write('last')"`]);
    run(one, 'manual');
    expect(log(one, tree(one)).trimEnd().split('\n').slice(-2)).toEqual(['last', 'exit: 0']);
  });

  it('(f4) makes the log folder itself, and works from a subdirectory', () => {
    const d = repo([PASS]);
    expect(existsSync(join(d, '.loctx'))).toBe(false);
    mkdirSync(join(d, 'sub'));
    const r = spawnSync('sh', [join('..', GATE_SCRIPT), 'manual'], {
      cwd: join(d, 'sub'),
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    expect(logs(d)).toEqual([`${tree(d)}.log`]);
  });

  it('(f6) commits made again by a rebase have no log until each is checked out and run as "audit"', () => {
    const d = repo([PASS]);
    const base = git(d, 'rev-parse', '--abbrev-ref', 'HEAD');
    git(d, 'checkout', '-q', '-b', 'work');
    for (const n of ['one', 'two']) {
      writeFileSync(join(d, `${n}.txt`), `${n}\n`);
      git(d, 'add', '-A');
      expect(commit(d, '-m', n).status).toBe(0);
    }
    // the base moves, and the branch is rebuilt on it: new trees, and no hook ran for them
    git(d, 'checkout', '-q', base);
    writeFileSync(join(d, 'base.txt'), 'moved\n');
    git(d, 'add', '-A');
    git(d, 'commit', '-q', '--no-verify', '-m', 'base moves');
    git(d, 'checkout', '-q', 'work');
    git(d, 'rebase', '-q', base);
    const commits = git(d, 'rev-list', '--reverse', `${base}..work`).split('\n');
    expect(commits).toHaveLength(2);
    for (const c of commits) expect(logs(d)).not.toContain(`${tree(d, c)}.log`);
    // what the PM does before the audit (design §3-3)
    for (const c of commits) {
      git(d, 'checkout', '-q', '--detach', c);
      expect(run(d, 'audit').status).toBe(0);
      const text = log(d, tree(d, c));
      expect(headers(text)[0]).toMatch(/stage: audit worktree: clean$/);
      expect(text.trimEnd().split('\n').at(-1)).toBe('exit: 0');
    }
  });

  it('outside a repository it says so and exits 2', () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-nogit-'));
    writeFileSync(join(d, 'run-gates.sh'), renderGateScript());
    const r = spawnSync('sh', ['run-gates.sh', 'manual'], {
      cwd: d,
      encoding: 'utf8',
      env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('not inside a git work tree');
  });
});

const yaml = (extra = '') =>
  `schema: reins/gates@1\ngates:\n  check: { cmd: pnpm check }\n  slow: { cmd: pnpm e2e, optional: true }\n  build: { cmd: "pnpm build" }\n${extra}order: [build, check, slow]\n`;

const say = (w: string) => `node -e "console.log('${w}')"`;

/** Runs the script on this gates.yaml text; returns the run and the log of HEAD's tree. */
const runOn = (text: string) => {
  const d = repo([], text);
  const r = run(d, 'manual');
  return { d, r, text: log(d, tree(d)) };
};

const ranCommands = (t: string) =>
  t
    .split('\n')
    .filter((l) => l.startsWith('$ '))
    .map((l) => l.slice(2));

describe('the script reads gates.yaml when it runs (024 S-15–S-17, V-6)', () => {
  it('requiredGates still reads any YAML (for install and the hook proposals)', () => {
    expect(requiredGates(yaml())).toEqual(['pnpm build', 'pnpm check']);
    expect(requiredGates(undefined)).toEqual([]);
  });

  it('holds no command: one text whatever the gates are', () => {
    const script = renderGateScript();
    expect(script).not.toMatch(/npx|@bluenyang|curl|wget|reins\.js/);
    expect(script.split('\n').filter((l) => /\breins\b/.test(l) && !l.startsWith('#'))).toEqual([]);
    expect(script).not.toMatch(/\bunset\b|\bexport\b/);
    expect(script).not.toContain('pnpm');
  });

  it('runs order, skips names not in gates and gates not in order, and optional: true only', () => {
    const { r, text } = runOn(
      [
        'schema: reins/gates@1',
        'gates:',
        '  a:',
        `    cmd: ${say('a')}`,
        '  b:',
        `    cmd: ${say('b')}`,
        '    optional: true',
        '  c:',
        `    cmd: ${say('c')}`,
        '    optional: false',
        '  d:',
        `    cmd: ${say('d')}`,
        '    optional: "true"',
        '  e:',
        `    cmd: ${say('e')}`,
        'order:',
        '  - c',
        '  - missing',
        '  - b',
        '  - d',
        '  - a',
        '',
      ].join('\n'),
    );
    expect(r.status, r.stderr).toBe(0);
    expect(ranCommands(text)).toEqual([say('c'), say('d'), say('a')]);
    // without order: the order of gates
    const two = runOn(`gates:\n  x:\n    cmd: ${say('x')}\n  y:\n    cmd: ${say('y')}\n`);
    expect(ranCommands(two.text)).toEqual([say('x'), say('y')]);
  });

  it('reads plain, single- and double-quoted values, comments, CRLF and shell syntax in cmd', () => {
    const lines = [
      'gates:',
      `  p:`,
      `    cmd: node -e "console.log('plain' + 1)"   # a comment`,
      `  s:`,
      `    cmd: 'node -e "console.log(''it''+''s'')"'`,
      `  q:`,
      `    cmd: "node -e \\"console.log('dq')\\" # not a comment"`,
      `  sh:`,
      `    cmd: X=env1; echo "$X" | cat && echo '# kept'`,
      '',
    ];
    for (const eol of ['\n', '\r\n']) {
      const { r, text } = runOn(lines.join(eol));
      expect(r.status, r.stderr).toBe(0);
      expect(text).toContain('plain1');
      expect(text).toContain('its');
      expect(text).toContain('dq');
      expect(text).toContain('env1');
      expect(text).toContain('# kept');
      expect(ranCommands(text)[2]).toBe(`node -e "console.log('dq')" # not a comment`);
    }
  });

  it('stops at the first failure with its code', () => {
    const { r, text } = runOn(gatesYaml([FAIL, SECOND]));
    expect(r.status).toBe(3);
    expect(text).not.toContain('gate two ran');
    expect(text.trimEnd().split('\n').at(-1)).toBe('exit: 3');
  });

  it.each([
    ['flow style', `gates:\n  a: { cmd: X }\n`, 2],
    ['flow style', `gates: { a: { cmd: X } }\n`, 1],
    ['no gates section', `schema: reins/gates@1\n`, 1],
    ['no gates section', ``, 0],
    ['a multi-line value', `gates:\n  a:\n    cmd: |\n      X\n`, 3],
    ['a multi-line value', `gates:\n  a:\n    cmd: echo one\n      two\n`, 4],
    ['a tab in the indentation', `gates:\n  a:\n\tcmd: X\n`, 3],
    ['an empty cmd', `gates:\n  a:\n    cmd: ""\n`, 3],
    ['the gate a twice', `gates:\n  a:\n    cmd: X\n  a:\n    cmd: X\n`, 4],
    ['an anchor or alias', `gates:\n  a:\n    cmd: &x X\n`, 3],
    ['flow style', `gates:\n  a:\n    cmd: X\norder: [a]\n`, 4],
  ])('refuses %s (line %i) and runs nothing', (why, body, line) => {
    const d = repo([]);
    const marker = join(d, 'ran.txt');
    writeFileSync(
      join(d, '.agents/harness/gates.yaml'),
      body.replaceAll('X', `node -e "require('fs').writeFileSync('ran.txt','x')"`),
    );
    const r = run(d, 'manual');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(`line ${line}: ${why}`);
    expect(existsSync(marker)).toBe(false);
    expect(log(d, tree(d)).trimEnd().split('\n').at(-1)).toBe('exit: 2');
  });

  it('the empty gates.yaml install writes for no gate passes with "no required gate" (review 1)', () => {
    const { r, text } = runOn(buildGates('/x', []));
    expect(r.status, r.stderr).toBe(0);
    expect(text).toContain('no required gate');
    const flow = runOn('gates: {}\norder: []\n');
    expect(flow.r.status).toBe(0);
    // an empty order present runs nothing, as requiredGates reads it (review 2)
    const none = runOn(`gates:\n  a:\n    cmd: ${say('SHOULD_NOT_RUN')}\norder: []\n`);
    expect(none.r.status).toBe(0);
    expect(ranCommands(none.text)).toEqual([]);
    expect(none.text).toContain('no required gate');
    expect(requiredGates(`gates:\n  a:\n    cmd: x\norder: []\n`)).toEqual([]);
  });

  it('without gates.yaml it stops with exit 2; with no required gate it says so and passes', () => {
    const d = repo([PASS]);
    rmSync(join(d, '.agents/harness/gates.yaml'));
    const r = run(d, 'manual');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no .agents/harness/gates.yaml');
    const none = runOn(`gates:\n  e2e:\n    cmd: ${say('x')}\n    optional: true\n`);
    expect(none.r.status).toBe(0);
    expect(none.text).toContain('no required gate');
    expect(none.text.trimEnd().split('\n').at(-1)).toBe('exit: 0');
  });

  it('a change to gates.yaml alone is what the next run does', () => {
    const d = repo([PASS]);
    expect(run(d, 'manual').stdout).toContain('gate one ok');
    writeFileSync(join(d, '.agents/harness/gates.yaml'), gatesYaml([SECOND]));
    const r = run(d, 'manual');
    expect(r.stdout).toContain('gate two ran');
    expect(r.stdout).not.toContain('gate one ok');
  });

  it('a gate still reads the hook stdin, not the list of commands', () => {
    const d = repo([`node -e "process.stdin.pipe(process.stdout)"`, SECOND]);
    const r = spawnSync('sh', [GATE_SCRIPT, 'pre-push'], {
      cwd: d,
      input: 'from the hook\n',
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('from the hook');
    expect(r.stdout).toContain('gate two ran');
  });

  it('a command with quotes is read back as it was', () => {
    const d = repo([`node -e "console.log('its' + 'fine')"`, `node -e 'console.log("single")'`]);
    const r = run(d, 'manual');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('itsfine');
    expect(r.stdout).toContain('single');
  });
});

const sayRan = (w: string) => `node -e "console.log('ran ${w}')"`;

/** The last run in the log of `t`: the gates that ran, the gates skipped with why, the changed line. */
const lastRun = (d: string, t = tree(d)) => {
  const text = log(d, t);
  const lines = text.slice(text.lastIndexOf('\n== ') + 1).split('\n');
  return {
    ran: lines.filter((l) => l.startsWith('run ')).map((l) => l.slice(4, l.indexOf(':'))),
    skipped: Object.fromEntries(
      lines
        .filter((l) => l.startsWith('skip '))
        .map((l) => [l.slice(5, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]),
    ),
    changed: lines.find((l) => l.startsWith('changed: ')) ?? '',
    out: lines.filter((l) => l.startsWith('ran ')),
    text: lines.join('\n'),
  };
};

/** Runs the gate script at pre-push with these push lines on stdin. */
const push = (d: string, lines: string[]) =>
  spawnSync('sh', [GATE_SCRIPT, 'pre-push'], {
    cwd: d,
    input: lines.map((l) => `${l}\n`).join(''),
    encoding: 'utf8',
  });

const commitFiles = (d: string, files: Record<string, string>) => {
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(join(d, f, '..'), { recursive: true });
    writeFileSync(join(d, f), body);
  }
  git(d, 'add', '-A');
  const c = commit(d, '-m', Object.keys(files).join(' '));
  expect(c.status, c.stderr).toBe(0);
  return lastRun(d);
};

/** Spec 025 R-5, D-1, D-2 (plan 1): gates by area and stage; the list of gates that ran is asserted. */
describe('gates by area (spec 025 D-1, D-2)', () => {
  /** gates.yaml 2: an always gate, one per area, one only at pre-push, one optional. */
  const V2 = [
    'schema: reins/gates@2',
    'areas:',
    '  cli:',
    '    - cli/**',
    '    - package.json',
    '  docs:',
    '    - docs/**',
    '    - "*.md"',
    '  notes:',
    "    - 'my notes/**'",
    'gates:',
    '  always:',
    `    cmd: ${sayRan('always')}`,
    '  lint:',
    `    cmd: ${sayRan('lint')}`,
    '    areas:',
    '      - cli',
    '  docs:',
    `    cmd: ${sayRan('docs')}`,
    '    areas:',
    '    - docs',
    '    - notes',
    '  build:',
    `    cmd: ${sayRan('build')}`,
    '    areas:',
    '      - cli',
    '    on:',
    '      - pre-push',
    '  slow:',
    `    cmd: ${sayRan('slow')}`,
    '    optional: true',
    'order:',
    '  - always',
    '  - lint',
    '  - docs',
    '  - build',
    '  - slow',
    '',
  ].join('\n');
  const GATES = '.agents/harness/gates.yaml';
  /** A repository with V2 (or `text`), files in each area and outside them, the hooks, one commit. */
  const repo2 = (text = V2) => {
    const d = repo([], text);
    mkdirSync(join(d, 'cli'));
    mkdirSync(join(d, 'docs'));
    writeFileSync(join(d, 'cli/a.ts'), 'a\n');
    writeFileSync(join(d, 'docs/a.md'), 'a\n');
    writeFileSync(join(d, 'README.md'), 'r\n');
    git(d, 'add', '-A');
    git(d, 'commit', '-q', '--no-verify', '-m', 'files');
    return d;
  };

  it('pre-commit: a docs-only commit runs the always gate and docs; lint is skipped with why', () => {
    const d = repo2();
    const r = commitFiles(d, { 'docs/a.md': 'b\n' });
    expect(r.ran).toEqual(['always', 'docs']);
    expect(r.out).toEqual(['ran always', 'ran docs']);
    expect(r.skipped).toEqual({
      lint: 'no change in cli',
      build: 'not on pre-commit',
      slow: 'optional',
    });
    expect(r.changed).toBe('changed: 1 file, areas touched: docs');
    expect(r.text).toContain('run docs: changed in docs');
    expect(r.text).toContain('run always: always');
  });

  it('pre-commit: a cli commit runs lint; a root *.md is docs, a nested one only through docs/**', () => {
    const d = repo2();
    expect(commitFiles(d, { 'cli/a.ts': 'b\n' }).ran).toEqual(['always', 'lint']);
    expect(commitFiles(d, { 'package.json': '{}\n' }).ran).toEqual(['always', 'lint']);
    expect(commitFiles(d, { 'README.md': 'x\n' }).ran).toEqual(['always', 'docs']);
    // `*` does not cross a directory: cli/README.md is in cli, not in docs
    const nested = commitFiles(d, { 'cli/README.md': 'x\n' });
    expect(nested.ran).toEqual(['always', 'lint']);
    expect(nested.changed).toBe('changed: 1 file, areas touched: cli');
    // both areas at once
    expect(commitFiles(d, { 'cli/b.ts': 'x\n', 'docs/b.md': 'x\n' }).ran).toEqual([
      'always',
      'lint',
      'docs',
    ]);
  });

  it('a file in no area runs the always gates only; so does an empty commit', () => {
    const d = repo2();
    const r = commitFiles(d, { 'a.txt': 'changed\n' });
    expect(r.ran).toEqual(['always']);
    expect(r.changed).toBe('changed: 1 file, areas touched: none');
    const e = commit(d, '--allow-empty', '-m', 'empty');
    expect(e.status, e.stderr).toBe(0);
    const empty = lastRun(d);
    expect(empty.ran).toEqual(['always']);
    expect(empty.changed).toBe('changed: 0 files, areas touched: none');
    expect(empty.skipped['docs']).toBe('no change in docs, notes');
  });

  it('file names with spaces match; a name with a newline makes the files unknown, so every area counts', () => {
    const d = repo2();
    const spaced = commitFiles(d, { 'my notes/to do.txt': 'x\n' });
    expect(spaced.ran).toEqual(['always', 'docs']);
    expect(spaced.text).toContain('run docs: changed in notes');
    expect(commitFiles(d, { 'docs/two words.md': 'x\n' }).ran).toEqual(['always', 'docs']);
    if (process.platform !== 'win32') {
      const nl = commitFiles(d, { 'odd\nname.txt': 'x\n' });
      expect(nl.ran).toEqual(['always', 'lint', 'docs']);
      expect(nl.changed).toBe('changed: not known (a file name with a newline), every area counts');
      expect(nl.text).toContain('run lint: the changed files are not known');
      // on still holds at a hook stage
      expect(nl.skipped['build']).toBe('not on pre-commit');
    }
  });

  it('a commit that changes gates.yaml or the script runs every area', () => {
    const d = repo2();
    const r = commitFiles(d, { '.agents/harness/gates.yaml': V2 + '# narrowed\n' });
    expect(r.ran).toEqual(['always', 'lint', 'docs']);
    expect(r.changed).toBe('changed: not known (the gates themselves changed), every area counts');
  });

  it('a schema 1 gates.yaml runs every required gate at every stage, as before', () => {
    const d = repo([sayRan('one'), sayRan('two')]);
    writeFileSync(join(d, 'docs.md'), 'x\n');
    git(d, 'add', '-A');
    expect(commit(d, '-m', 'docs').status).toBe(0);
    expect(lastRun(d).ran).toEqual(['g1', 'g2']);
    expect(lastRun(d).out).toEqual(['ran one', 'ran two']);
    expect(commit(d, '--allow-empty', '-m', 'empty').status).toBe(0);
    expect(lastRun(d).ran).toEqual(['g1', 'g2']);
    for (const stage of ['pre-push', 'manual', 'ci']) {
      expect(run(d, stage).status).toBe(0);
      expect(lastRun(d).ran).toEqual(['g1', 'g2']);
    }
  });

  it('any other stage runs every required gate, whatever the areas and on', () => {
    const d = repo2();
    for (const stage of ['manual', 'ci', 'audit', 'nightly']) {
      expect(run(d, stage).status).toBe(0);
      const r = lastRun(d);
      expect(r.ran).toEqual(['always', 'lint', 'docs', 'build']);
      expect(r.skipped).toEqual({ slow: 'optional' });
      expect(r.changed).toBe(`changed: not looked at, stage ${stage} runs every gate`);
    }
  });

  /** Push lines as git writes them to the pre-push hook. */
  const ZERO = '0'.repeat(40);

  it('pre-push: the files between the remote and the local commit; a deletion pushes none', () => {
    const d = repo2();
    const before = git(d, 'rev-parse', 'HEAD');
    writeFileSync(join(d, 'docs/a.md'), 'pushed\n');
    git(d, 'commit', '-q', '--no-verify', '-am', 'docs');
    const head = git(d, 'rev-parse', 'HEAD');
    expect(push(d, [`refs/heads/work ${head} refs/heads/work ${before}`]).status).toBe(0);
    let r = lastRun(d);
    expect(r.ran).toEqual(['always', 'docs']);
    expect(r.skipped['build']).toBe('no change in cli');
    expect(r.skipped['lint']).toBe('no change in cli');
    // two refs: the files of both
    writeFileSync(join(d, 'cli/a.ts'), 'pushed\n');
    git(d, 'commit', '-q', '--no-verify', '-am', 'cli');
    const cli = git(d, 'rev-parse', 'HEAD');
    expect(
      push(d, [
        `refs/heads/work ${head} refs/heads/work ${before}`,
        `refs/heads/other ${cli} refs/heads/other ${head}`,
      ]).status,
    ).toBe(0);
    expect(lastRun(d).ran).toEqual(['always', 'lint', 'docs', 'build']);
    // a deletion only: nothing changed, the always gate runs
    expect(push(d, [`(delete) ${ZERO} refs/heads/gone ${before}`]).status).toBe(0);
    r = lastRun(d);
    expect(r.ran).toEqual(['always']);
    expect(r.changed).toBe('changed: 0 files, areas touched: none');
  });

  it('pre-push: no refs, a remote commit not here or a line git does not write make every area count', () => {
    const d = repo2();
    const head = git(d, 'rev-parse', 'HEAD');
    for (const [lines, why] of [
      [[], 'no refs on stdin'],
      [
        [`refs/heads/x ${head} refs/heads/x ${'1'.repeat(40)}`],
        'cannot compare refs/heads/x with refs/heads/x',
      ],
      [[`refs/heads/x ${head}`], 'a ref line git does not write'],
    ] as const) {
      expect(push(d, [...lines]).status).toBe(0);
      const r = lastRun(d);
      expect(r.changed).toBe(`changed: not known (${why}), every area counts`);
      expect(r.ran).toEqual(['always', 'lint', 'docs', 'build']);
    }
  });

  it('pre-push of a new branch: from its merge base with the default branch; the gates get the hook stdin', () => {
    const d = repo2();
    const base = git(d, 'rev-parse', '--abbrev-ref', 'HEAD');
    const remote = mkdtempSync(join(tmpdir(), 'reins-remote-'));
    git(remote, 'init', '-q', '--bare');
    git(d, 'remote', 'add', 'origin', remote);
    // the default branch itself, pushed first: its own commit is no base, so every area counts
    const first = spawnSync('git', ['push', '-q', 'origin', base], { cwd: d, encoding: 'utf8' });
    expect(first.status, first.stderr).toBe(0);
    expect(lastRun(d).changed).toMatch(/^changed: not known \(no merge base for the new branch /);
    expect(lastRun(d).ran).toEqual(['always', 'lint', 'docs', 'build']);
    // a branch with a cli commit: only the cli gates and the always gate
    git(d, 'checkout', '-q', '-b', 'feature');
    writeFileSync(join(d, 'cli/a.ts'), 'feature\n');
    git(d, 'commit', '-q', '--no-verify', '-am', 'cli');
    // a gate that reads the hook stdin, as before
    const text = read(d, GATES).replace(
      `    cmd: ${sayRan('build')}`,
      `    cmd: node -e "process.stdin.pipe(process.stdout)"`,
    );
    writeFileSync(join(d, GATES), text);
    git(d, 'commit', '-q', '--no-verify', '-am', 'stdin gate');
    const p = spawnSync('git', ['push', '-q', 'origin', 'feature'], { cwd: d, encoding: 'utf8' });
    expect(p.status, p.stderr).toBe(0);
    const r = lastRun(d);
    // the branch also changed gates.yaml (the stdin gate), so every area counts
    expect(r.changed).toBe('changed: not known (the gates themselves changed), every area counts');
    expect(r.ran).toEqual(['always', 'lint', 'docs', 'build']);
    expect(r.text).toContain(
      `refs/heads/feature ${git(d, 'rev-parse', 'HEAD')} refs/heads/feature ${ZERO}`,
    );
    // a new branch from the default branch with a cli commit only: the cli gates and the always gate
    git(d, 'checkout', '-q', '-b', 'only-cli', base);
    writeFileSync(join(d, 'cli/a.ts'), 'only cli\n');
    git(d, 'commit', '-q', '--no-verify', '-am', 'cli only');
    const q = spawnSync('git', ['push', '-q', 'origin', 'only-cli'], { cwd: d, encoding: 'utf8' });
    expect(q.status, q.stderr).toBe(0);
    const c = lastRun(d);
    expect(c.changed).toBe('changed: 1 file, areas touched: cli');
    expect(c.ran).toEqual(['always', 'lint', 'build']);
    expect(c.skipped['docs']).toBe('no change in docs, notes');
  });

  it('a gate that names an area areas: does not define stops the run before any gate', () => {
    const d = repo2(V2.replace('      - cli\n    on:', '      - nope\n    on:'));
    const r = run(d, 'manual');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('the gate build names the area nope, which areas: does not define');
    expect(log(d, tree(d))).not.toContain('ran ');
  });

  it.each([
    ['flow style', `areas:\n  cli: [cli/**]\ngates:\n  a:\n    cmd: X\n`, 2],
    ['flow style', `areas: { cli: x }\ngates:\n  a:\n    cmd: X\n`, 1],
    ['flow style', `gates:\n  a:\n    cmd: X\n    on: [pre-push]\n`, 4],
    ['an anchor or alias', `areas:\n  md:\n    - *.md\ngates:\n  a:\n    cmd: X\n`, 3],
    ['a list item outside areas or on', `gates:\n  a:\n    cmd: X\n    - b\n`, 4],
    ['an empty list item', `gates:\n  a:\n    cmd: X\n    on:\n      -\n`, 5],
    ['a glob outside an area', `areas:\n  - x\ngates:\n  a:\n    cmd: X\n`, 2],
    ['the area a twice', `areas:\n  a:\n    - x\n  a:\n    - y\ngates:\n  a:\n    cmd: X\n`, 4],
    [
      'the key on twice in the gate a',
      `gates:\n  a:\n    cmd: X\n    on:\n      - pre-push\n    on: pre-commit\n`,
      6,
    ],
    ['a tab in the indentation', `areas:\n  a:\n\t- x\ngates:\n  a:\n    cmd: X\n`, 3],
    // review of PR #57: a list whose items stand at two indentations is no YAML
    [
      'a list item at another indentation',
      `gates:\n  a:\n    cmd: X\n    on:\n      - pre-commit\n    - pre-push\n`,
      6,
    ],
    [
      'a list item at another indentation',
      `areas:\n  a:\n    - x/**\n  - y/**\ngates:\n  a:\n    cmd: X\n`,
      4,
    ],
  ])('refuses %s in the version 2 keys (line %i) and runs nothing', (why, body, line) => {
    const d = repo([]);
    writeFileSync(
      join(d, GATES),
      body.replaceAll('X', `node -e "require('fs').writeFileSync('ran.txt','x')"`),
    );
    const r = run(d, 'manual');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(`line ${line}: ${why}`);
    expect(existsSync(join(d, 'ran.txt'))).toBe(false);
  });

  it('a comment as the value of on or areas is no value: the gate runs at every stage, in every area', () => {
    // review of PR #57: `on: # …` was read as the stage "#"
    const d = repo2(
      V2.replace(
        /(  lint:\n    cmd: [^\n]*\n)(?:    [^\n]*\n)*/,
        '$1    areas: # any\n    on: # any stage\n',
      ),
    );
    const r = commitFiles(d, { 'a.txt': 'x\n' });
    expect(r.ran).toContain('lint');
    expect(r.text).toContain('run lint: always');
  });

  it('leaves no file of its own behind in the log folder', () => {
    const d = repo2();
    commitFiles(d, { 'docs/a.md': 'again\n' });
    push(d, [
      `refs/heads/x ${git(d, 'rev-parse', 'HEAD')} refs/heads/x ${git(d, 'rev-parse', 'HEAD~1')}`,
    ]);
    expect(logs(d).every((f) => f.endsWith('.log'))).toBe(true);
  });
});

describe('the glob and plan of the script and of TypeScript agree (spec 025 D-1)', () => {
  const CASES: [string, string, boolean][] = [
    ['*.md', 'README.md', true],
    ['*.md', 'docs/a.md', false],
    ['docs/**', 'docs/a.md', true],
    ['docs/**', 'docs/x/y/z.md', true],
    ['docs/**', 'docs', false],
    ['docs/**', 'mydocs/a.md', false],
    ['**/*.ts', 'a.ts', true],
    ['**/*.ts', 'cli/src/a.ts', true],
    ['**/*.ts', 'cli/src/a.tsx', false],
    ['cli/**/test/*.ts', 'cli/test/a.ts', true],
    ['cli/**/test/*.ts', 'cli/x/y/test/a.ts', true],
    ['cli/**/test/*.ts', 'cli/test/x/a.ts', false],
    ['?.txt', 'a.txt', true],
    ['?.txt', 'ab.txt', false],
    ['?.txt', '/.txt', false],
    ['a.b', 'a.b', true],
    ['a.b', 'axb', false],
    ['a+b(c)[d]{e}|f$g^h', 'a+b(c)[d]{e}|f$g^h', true],
    ['a+b(c)[d]{e}|f$g^h', 'aab(c)[d]{e}|f$g^h', false],
    ['my notes/**', 'my notes/to do.txt', true],
    ['package.json', 'package.json', true],
    ['package.json', 'cli/package.json', false],
    ['**', 'any/thing', true],
  ];

  it.each(CASES)('%s against %s: %s', (glob, path, expected) => {
    expect(areaRegExp(glob).test(path)).toBe(expected);
  });

  it('the awk of the script matches the same, one run for every case', () => {
    const d = mkdtempSync(join(tmpdir(), 'reins-awk-'));
    const lines = ['areas:'];
    const gates = ['gates:'];
    CASES.forEach(([glob], i) => {
      lines.push(`  a${i}:`, `    - '${glob}'`);
      gates.push(`  g${i}:`, `    cmd: c${i}`, '    areas:', `      - a${i}`);
    });
    writeFileSync(join(d, 'gates.yaml'), [...lines, ...gates, ''].join('\n'));
    const ran: boolean[] = CASES.map((_, i) => {
      writeFileSync(join(d, 'files'), `${CASES[i]![1]}\n`);
      const out = execFileSync(
        'awk',
        ['-v', 'stage=pre-commit', '-v', 'known=yes', '-v', 'cfile=files', GATE_AWK, 'gates.yaml'],
        { cwd: d, encoding: 'utf8' },
      );
      return out.split('\n').includes(`> c${i}`);
    });
    expect(ran).toEqual(CASES.map((c) => c[2]));
  });

  it('gatePlan says what the script says', () => {
    const text = [
      'areas:',
      '  cli:',
      '    - cli/**',
      'gates:',
      '  a:',
      '    cmd: A',
      '  b:',
      '    cmd: B',
      '    areas: cli',
      '  c:',
      '    cmd: C',
      '    on: pre-push',
      '  d:',
      '    cmd: D',
      '    optional: true',
      '',
    ].join('\n');
    const plan = (stage: string, files: string[] | null) =>
      gatePlan(text, stage, files).map((x) => `${x.run ? 'run' : 'skip'} ${x.name}: ${x.reason}`);
    expect(plan('pre-commit', ['docs/x.md'])).toEqual([
      'run a: always',
      'skip b: no change in cli',
      'skip c: not on pre-commit',
      'skip d: optional',
    ]);
    expect(plan('pre-commit', ['cli/x.ts'])).toContain('run b: changed in cli');
    expect(plan('pre-push', null)).toEqual([
      'run a: always',
      'run b: the changed files are not known',
      'run c: always',
      'skip d: optional',
    ]);
    expect(plan('manual', ['docs/x.md'])).toContain('run b: stage manual runs every gate');
    // a change to the gates themselves runs every area
    expect(plan('pre-commit', ['.agents/harness/gates.yaml'])).toContain(
      'run b: the gates themselves changed',
    );
    expect(requiredGates(text)).toEqual(['A', 'B', 'C']);
    // the same text through the awk of the script
    const d = mkdtempSync(join(tmpdir(), 'reins-awk-'));
    writeFileSync(join(d, 'gates.yaml'), text);
    writeFileSync(join(d, 'files'), 'docs/x.md\n');
    const out = execFileSync(
      'awk',
      ['-v', 'stage=pre-commit', '-v', 'known=yes', '-v', 'cfile=files', GATE_AWK, 'gates.yaml'],
      { cwd: d, encoding: 'utf8' },
    );
    expect(
      out
        .split('\n')
        .filter((l) => /^= (run|skip) /.test(l))
        .map((l) => l.slice(2)),
    ).toEqual(plan('pre-commit', ['docs/x.md']));
    expect(() =>
      gatePlan('areas: {}\ngates:\n  a:\n    cmd: A\n    areas: [x]\n', 'pre-commit', []),
    ).toThrow('the gate a names the area x');
  });
});

describe('the gates skill (spec 025 R-5)', () => {
  const path = join(process.cwd(), 'skills/gates/SKILL.md');
  const text = readFileSync(path, 'utf8');
  it('conforms, is short, and says what the agent proposes first, asks and never edits', () => {
    expect(validateSkillFile(path)).toEqual([]);
    expect(text.split('\n').length).toBeLessThan(100);
    expect(text).toContain('take out or tidy first');
    expect(text).toContain('ask the user before you change the gate');
    expect(text).toContain('in a commit of its own');
    expect(text).toMatch(/Edit `\.agents\/harness\/run-gates\.sh`/);
    expect(text).not.toMatch(/^\s*(npx |reins )/m);
  });
});
