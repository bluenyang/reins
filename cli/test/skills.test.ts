import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateSkillFile } from '../src/lib/skills.js';
import { renderDelegation } from '../src/lib/agents-md.js';
import type { BindingsV2 } from '../src/lib/bindings.js';

function skill(dir: string, name: string, fm: string, body = '# x\n'): string {
  const d = join(dir, name);
  mkdirSync(d, { recursive: true });
  const p = join(d, 'SKILL.md');
  writeFileSync(p, `---\n${fm}\n---\n${body}`);
  return p;
}

describe('SKILL.md format layer (Agent Skills spec)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'reins-'));
  it('accepts a conforming skill', () => {
    const p = skill(
      tmp,
      'reins-loop',
      'name: reins-loop\ndescription: Runs one ticket through the loop. Use when a ticket is ready.',
    );
    expect(validateSkillFile(p)).toEqual([]);
  });
  it('rejects name/directory mismatch, bad names, reserved words, empty description', () => {
    const p = skill(tmp, 'alpha', 'name: Alpha_One\ndescription: ""');
    const msgs = validateSkillFile(p)
      .map((i) => i.message)
      .join(' | ');
    expect(msgs).toMatch(/lowercase/);
    expect(msgs).toMatch(/description/);
    const q = skill(tmp, 'claude-helper', 'name: claude-helper\ndescription: nope');
    expect(
      validateSkillFile(q)
        .map((i) => i.message)
        .join(),
    ).toMatch(/reserved word "claude"/);
  });
  it('rejects a file without frontmatter', () => {
    const d = join(tmp, 'bare');
    mkdirSync(d);
    const p = join(d, 'SKILL.md');
    writeFileSync(p, '# no frontmatter\n');
    expect(validateSkillFile(p)[0]?.message).toMatch(/frontmatter/);
  });
});

const STAGES = [
  'onboard',
  'roadmap',
  'intent',
  'spec',
  'implement',
  'review',
  'test',
  'merge',
  'audit',
  'release',
  'retro',
];

describe('stage skills (019 S-9, design §3-1)', () => {
  const read = (n: string) => readFileSync(join(process.cwd(), 'skills', n, 'SKILL.md'), 'utf8');
  /** One managed block of the AGENTS.md template, by name. */
  const block = (name: string) => {
    const t = readFileSync(join(process.cwd(), 'harness/templates/agents-md-blocks.md'), 'utf8');
    const m = new RegExp(
      `<!-- reins:begin ${name} [^>]*-->\\n([\\s\\S]*?)<!-- reins:end ${name} -->`,
    ).exec(t);
    if (!m) throw new Error(`no block ${name}`);
    return m[1]!;
  };
  /** The text of one `## n. Title` section of a skill, up to the next `## `. */
  const section = (text: string, heading: string) => {
    const i = text.indexOf(heading);
    if (i < 0) throw new Error(`no section ${heading}`);
    const j = text.indexOf('\n## ', i + heading.length);
    return text.slice(i, j < 0 ? undefined : j);
  };
  it('ships the eleven skills and nothing else but the plugin setup', () => {
    expect(
      readdirSync(join(process.cwd(), 'skills'))
        // gates (spec 025 R-5) is no stage of the flow; gate-script.test.ts checks it
        .filter((d) => d !== 'reins-setup' && d !== 'gates')
        .toSorted(),
    ).toEqual([...STAGES].toSorted());
  });
  it('the audit gets the PR and CI records from the PM and stays offline (020 S-9, S-10)', () => {
    const audit = read('audit');
    expect(audit).toContain('the PM collects for every PR merged in the version');
    expect(audit).toContain('`gh pr checks <n>`');
    expect(audit).toContain('The audit runs without a network');
    const role = readFileSync(join(process.cwd(), 'harness/roles/auditor.md'), 'utf8');
    expect(role).toContain('fetch from the network');
    expect(role).toContain('the PR and CI records the PM collected');
  });
  it("the audit counts only reins' deny rules in .claude/settings.json as drift (021 S-6)", () => {
    const sentence = "only reins' deny rules count";
    expect(read('audit')).toContain(sentence);
    expect(readFileSync(join(process.cwd(), 'harness/roles/auditor.md'), 'utf8')).toContain(
      sentence,
    );
    const design = (f: string) => readFileSync(join(process.cwd(), 'docs', f), 'utf8');
    expect(design('design.md')).toContain('**`.claude/settings.json` is merged.**');
    expect(design('design.ko.md')).toContain('**`.claude/settings.json`은 합친다.**');
  });
  it('the harness changelog has a line for every unit of 0.3.2 (022 S-29, V-11)', () => {
    const t = readFileSync(join(process.cwd(), 'harness/CHANGELOG.md'), 'utf8');
    const s = t.slice(t.indexOf('## 0.3.2'), t.indexOf('## 0.3.1'));
    for (const k of [
      'One flow after the approvals',
      'Adjusting the spec while working',
      'Two audits per version',
      'Accepted findings',
      'agents-md-guide.md',
      'Where a loop ends',
      'Merge, review and retro',
      'The report of `update`',
      'The PM is the model in the conversation',
    ])
      expect(s, k).toContain(k);
  });
  it.each(STAGES)('%s delegates from the personal table first when there is one (020 S-4)', (n) => {
    const t = read(n);
    expect(t.slice(t.indexOf('## 3. Delegation')).split('\n')[1]).toMatch(
      /^Check `\.loctx\/delegation\.local\.md` if it exists, otherwise the delegation table in AGENTS\.md\./,
    );
  });
  it.each(STAGES)('%s conforms, has the six sections and never runs reins', (n) => {
    expect(validateSkillFile(join(process.cwd(), 'skills', n, 'SKILL.md'))).toEqual([]);
    const t = read(n);
    for (const h of [
      '## 1. When',
      '## 2. Procedure',
      '## 3. Delegation',
      '## 4. Files and lifetime',
      '## 5. Next',
      '## 6. Stop and ask',
    ])
      expect(t, h).toContain(h);
    expect(t).not.toMatch(
      /npx @bluenyang\/reins|node cli\/dist\/reins|`reins (check|gate|new|status|metrics|retro|knowledge|unit|approve|dispatch)/,
    );
  });
  it('force push is open only for a named work branch (024 S-27, V-9)', () => {
    expect(read('merge')).toContain('naming the branch');
    expect(read('merge')).toContain('git push --force-with-lease origin <branch>');
    expect(read('merge')).not.toMatch(/- Never force-push, /);
    expect(read('release')).toContain('force-pushing the default branch or a tag');
    expect(block('stops')).toContain('force push to the default branch or a tag');
  });

  it('the 0.3.3 retro sentences are in the skills (024 S-20–S-25, V-9)', () => {
    const table: [string[], string][] = [
      [['intent', 'implement'], 'open it before anything else and use its table'],
      [['review'], 'git diff --stat <base>..<head>'],
      [['review'], 'the files of the diff it received match that list'],
      [
        [
          'intent',
          'spec',
          'review',
          'test',
          'merge',
          'audit',
          'release',
          'retro',
          'implement',
          'roadmap',
          'onboard',
        ],
        'keep the request sent to another model and its final answer in .loctx/reports/<version>/ as they came',
      ],
      [['review', 'test'], 'compare the two language editions again after the last change'],
      [['spec'], 'read both roadmaps and the review records of the version being revised'],
      [['audit'], "rate each violation's severity"],
      [['audit'], 'opinions given without seeing each other'],
    ];
    for (const [skills, phrase] of table)
      for (const s of skills) expect(read(s), `${s}: ${phrase}`).toContain(phrase);
    // the delegation block's first line says the same (S-20)
    expect(renderDelegation({ mode: 'single' } as BindingsV2)).toContain(
      'open it before anything else and use its table',
    );
  });

  it('the next skills follow the flow', () => {
    const next = (n: string) =>
      [...section(read(n), '## 5. Next').matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
    const chain = ['roadmap', 'intent', 'spec', 'implement'];
    for (let i = 0; i < chain.length - 1; i++) expect(next(chain[i]!)).toEqual([chain[i + 1]]);
    expect(next('implement')).toEqual(['review']);
    expect(next('review')).toEqual(['implement', 'test']);
    expect(next('test')).toEqual(['merge']);
    // two audits: the first sits between the PR and the merge, the second between the release and the retro
    expect(next('merge')).toEqual(['audit', 'release']);
    expect(next('audit')).toEqual(['merge', 'retro']);
    expect(next('release')).toEqual(['audit', 'retro']);
    expect(next('retro')).toEqual(['roadmap']);
  });
  it('the second audit starts at the end of first.range (023 S-11–S-15)', () => {
    const f = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
    const audit = read('audit');
    expect(audit).toContain('`first.range`');
    expect(audit).toContain('default-branch SHA');
    expect(audit).toContain('copies that SHA into the audit request as it is');
    const tpl = f('harness/templates/audit.md')
      .split('\n')
      .find((l) => l.startsWith('second: { range:'));
    expect(tpl).toContain('first.range');
    expect(f('harness/roles/auditor.md')).toContain('`first.range`');
    for (const p of ['skills/audit/SKILL.md', 'harness/roles/auditor.md', 'docs/design.md'])
      expect(f(p)).not.toContain("first audit's head");
    expect(f('docs/design.ko.md')).not.toContain('1차 감사의 head');
  });
});
