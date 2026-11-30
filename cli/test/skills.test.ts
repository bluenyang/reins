import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitFrontmatter, validateSkillFile } from '../src/lib/skills.js';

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

/** The skills a project gets (design §3-1); `reins-setup` ships with the plugin only. */
const MODEL = ['gates', 'implement', 'intent', 'onboard', 'plan', 'review', 'spec'];
const PERSON = ['audit', 'release', 'retro'];
const ALL = [...MODEL, ...PERSON].toSorted();
/** The skills that carry `references/procedure.md` for the full profile (spec 025 plan 2). */
const WITH_REFERENCES = ['implement', 'intent', 'plan', 'review', 'spec'];

const SKILLS = join(process.cwd(), 'skills');
const read = (n: string) => readFileSync(join(SKILLS, n, 'SKILL.md'), 'utf8');
const front = (n: string) => splitFrontmatter(read(n)).data ?? {};

describe('0.4 skills (design §3-1, spec 025 R-1)', () => {
  it('ships these skills and the plugin setup, and no 0.3 stage that was removed', () => {
    expect(
      readdirSync(SKILLS)
        .filter((d) => d !== 'reins-setup')
        .toSorted(),
    ).toEqual(ALL);
    for (const gone of ['roadmap', 'test', 'merge'])
      expect(existsSync(join(SKILLS, gone)), gone).toBe(false);
  });

  it.each(ALL)('%s conforms to the format, stays short and never runs reins', (n) => {
    expect(validateSkillFile(join(SKILLS, n, 'SKILL.md'))).toEqual([]);
    const lines = read(n).split('\n').length;
    expect(lines, 'hard cap (D-3)').toBeLessThan(500);
    expect(lines, 'target').toBeLessThanOrEqual(60);
    expect(read(n)).not.toMatch(
      /npx @bluenyang\/reins|node cli\/dist\/reins|`reins (check|gate|new|status|metrics|retro|knowledge|unit|approve|dispatch)/,
    );
  });

  it.each(ALL)('%s has a third-person description that says what and when', (n) => {
    const d = String(front(n)['description']);
    expect(d).toMatch(/^[A-Z][a-z]+s\b/); // "Writes …", "Runs …": third person
    expect(d).not.toMatch(/^(I|You|We)\b/);
    expect(d).toMatch(/\b(Use when|[Rr]un only when a person asks)/);
  });

  it.each(PERSON)('%s starts only when a person asks, in the frontmatter and in its body', (n) => {
    expect(front(n)['disable-model-invocation']).toBe(true);
    expect(read(n)).toContain('Run this only when a person asks for it.');
  });

  it.each(MODEL)('%s is one the model may pick', (n) => {
    expect(front(n)['disable-model-invocation']).toBeUndefined();
  });

  it.each(ALL)('%s keeps no 0.3 flow wording', (n) => {
    const t = read(n);
    // onboard names the old wording it looks for in the project sections after an update (reset)
    const listed = n === 'onboard' ? ['waiver', 'two audits'] : [];
    // no six-section format, no chain of next skills, no fixed delegation sentence
    expect(t).not.toMatch(/^## \d\. /m);
    expect(t).not.toMatch(/\bNext\b/);
    expect(t).not.toContain('Check `.loctx/delegation.local.md` if it exists');
    // no quoted approvals, waivers, adjustment records, work units or mandatory audits
    for (const p of [
      'approvals:',
      'waiver',
      'A-n',
      'W-n',
      'two audits',
      'first audit',
      'second audit',
      'audit.required',
      '진행 or 수정',
    ].filter((p) => !listed.includes(p)))
      expect(t, p).not.toContain(p);
  });

  it.each(WITH_REFERENCES)('%s has a step-by-step reference for the full profile', (n) => {
    const ref = readFileSync(join(SKILLS, n, 'references', 'procedure.md'), 'utf8');
    expect(ref).toMatch(/^# .+ — step by step$/m);
    expect(ref).toContain('## Steps');
    expect(ref).toMatch(/```markdown\n/); // a file hand-off or record example
    // the same body in both profiles points to it only if it is there (progressive disclosure)
    expect(read(n)).toContain('If `references/procedure.md` sits next to this file, read it');
  });

  it('skills without a reference do not point to one', () => {
    for (const n of ALL.filter((x) => !WITH_REFERENCES.includes(x))) {
      expect(existsSync(join(SKILLS, n, 'references')), n).toBe(false);
      expect(read(n), n).not.toContain('references/procedure.md');
    }
  });
});

describe('what the skills hold (spec 025)', () => {
  it('review: the first review, the grades and when a fix is reviewed again (R-4)', () => {
    const t = read('review');
    for (const p of [
      'Every pull request gets one',
      'correctness only',
      '**Important**',
      '**Nit**',
      '**Pre-existing**',
      'Only these block the merge',
      'write each as an intent',
      'If one is fixed anyway, it is not reviewed again',
      'a reproduction test that now passes, the error gone, a grep result, a local edit within the',
      'the changed part alone is reviewed once more',
      'authentication and permissions, secrets, migrations, money and figures, anything',
      'report to the person and stop',
      'finding → fix → proof or re-review',
      'never this conversation',
      // kept from 0.3.3 (024 S-21, S-23): the reviewer checks the diff it got, editions are compared again
      'its `git diff --stat`',
      'first checks that the files of the diff match that list',
      'compare it with the other edition after the last change',
    ])
      expect(t, p).toContain(p);
  });

  it('plan: the person confirms it, recorded as agreed with their words (R-3)', () => {
    const t = read('plan');
    expect(t).toContain('agreed: { at: <date>, words: "<what they said>" }');
    expect(t).toContain('Never write words the person did not say.');
    for (const p of ['risks', 'threats', 'verification', 'what the person should watch'])
      expect(t, p).toContain(p);
  });

  it('implement: the fast lane, human changes, the completion report, push and PR only (R-3, R-7, R-11)', () => {
    const t = read('implement');
    expect(t).toContain('## The fast lane');
    expect(t).toContain('touches no public entry point, schema, dependency or migration');
    expect(t).toContain('"fast lane"');
    expect(t).toContain('## Changes a person made');
    expect(t).toContain('ask the person before you change or revert it');
    expect(t).toContain('That is as far as you go: the person merges and');
    expect(t).toContain('git push --force-with-lease origin <branch>');
    expect(t).toContain('naming the branch'); // 024 S-27: force push only for a named work branch
    // 024 S-22: what another model was asked and answered is kept as it came
    expect(t).toContain(
      'keep the request and its answer as they came under `.loctx/reports/<version>/`',
    );
    for (const p of [
      'what changed',
      'summary of the structure',
      'departed from the plan',
      'raw log paths',
    ])
      expect(t, p).toContain(p);
    // what the stops block said moved here (design §3-1)
    expect(t).toContain('The same work failed twice');
    expect(t).toContain('resume point in `.loctx/history/<version>.md`');
  });

  it('intent: research, objection, the four questions, local notes (R-1, R-10)', () => {
    const t = read('intent');
    expect(t).toContain('.loctx/intent/<YYYY-MM-DD>_<slug>.md');
    expect(t).toContain('offer another option');
    for (const q of ['why:', 'what:', 'how:', 'the end:']) expect(t, q).toContain(q);
    expect(t).toMatch(/`idea`.*`adopted`.*`dropped`/s);
    expect(t).toContain('`docs/ROADMAP.md`');
    expect(t).toContain('Do not raise again a proposal the person already rejected.');
  });

  it('spec: head, R-n, D-n, Q-n under .agents/spec/ (R-10)', () => {
    const t = read('spec');
    expect(t).toContain('`.agents/spec/<NNN>_<slug>/spec.md`');
    for (const p of ['rejected alternatives', '`R-n`', '`D-n`', '`Q-n`', 'out of scope'])
      expect(t, p).toContain(p);
    expect(t).toMatch(/draft`.*`in-progress`.*`done`/s);
  });

  it('release, audit: a person presses the button; the audit looks at risk only (R-3, R-6)', () => {
    const r = read('release');
    for (const c of ['gh pr merge', 'npm publish', 'gh release create', 'gh workflow run'])
      expect(r, c).toContain(c);
    expect(r).toContain('Do not run it');
    expect(r).toContain('Force-push the default branch or a tag, delete a tag'); // 024 S-27
    const a = read('audit');
    for (const k of [
      '**secrets**',
      '**red lines**',
      '**irreversible changes**',
      '**unverified checks**',
    ])
      expect(a, k).toContain(k);
    expect(a).toContain('never this conversation');
    // 020 S-9, S-10: the records are collected unedited and the audit stays offline
    expect(a).toContain('`gh pr checks <n>`');
    expect(a).toContain('without a network');
    expect(a).toContain('the recommended model');
    expect(a).toContain('is not a finding');
  });

  it('onboard handles every marker reins places, reset included (design §5, §7)', () => {
    const t = read('onboard');
    for (const m of ['onboarding', 'reconcile', 'mode-changed', 'tidy', 'reset'])
      expect(t, m).toContain(`**${m}**`);
    for (const todo of [
      'old flow wording',
      '`.loctx/ROADMAP.local.md` into notes under `.loctx/intent/`',
      'split the gates into areas',
      'the profile',
      'reference material, not current rules',
    ])
      expect(t, todo).toContain(todo);
  });

  it('retro is optional and ends with clean-up, knowledge only on the person’s word (Q-1)', () => {
    const t = read('retro');
    expect(t).toContain('The retro is optional');
    expect(t).toContain('"knowledge candidates: none"');
    expect(t).toContain('Apply only what the person accepts');
    expect(t).toContain('delete `.loctx/reports/<version>/`');
  });
});
