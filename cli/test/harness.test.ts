import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { redLines } from '../src/lib/harness.js';
import { splitFrontmatter } from '../src/lib/skills.js';
import { loadSchemas, schemaFor, validateFile } from '../src/lib/schema.js';

const ROOT = join(import.meta.dirname, '..', '..');
const HARNESS = join(ROOT, 'harness');

describe('harness sources match the design (docs/design.md)', () => {
  it('has the seven role groups of §2-2, each role with does, must_not and tools', () => {
    const groups = readdirSync(join(HARNESS, 'roles'))
      .map((f) => f.replace(/\.md$/, ''))
      .toSorted();
    expect(groups).toEqual([
      'advisor',
      'auditor',
      'executor',
      'implementer',
      'pl',
      'planner',
      'pm',
    ]);
    for (const g of groups) {
      const { data } = splitFrontmatter(readFileSync(join(HARNESS, 'roles', `${g}.md`), 'utf8'));
      expect(data?.['group']).toBe(g);
      const roles = data?.['roles'] as Record<
        string,
        { does?: string; must_not?: unknown[]; tools?: object }
      >;
      expect(Object.keys(roles).length).toBeGreaterThan(0);
      for (const [r, spec] of Object.entries(roles)) {
        expect(spec.does, `${g}/${r}`).toBeTruthy();
        expect(spec.must_not?.length, `${g}/${r}`).toBeTruthy();
        expect(spec.tools, `${g}/${r}`).toBeTruthy();
      }
    }
  });

  it('has the common red lines C1–C9, C4 with the secret patterns, C6 with merging and releasing', () => {
    const rules = redLines(HARNESS);
    expect(rules.map((r) => r.id)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9']);
    expect(rules.find((r) => r.id === 'C4')?.patterns).toContain('.env.*');
    // design §2: merging and releasing, and raising a rejected proposal again
    const c6 = rules.find((r) => r.id === 'C6')!;
    expect(c6.text).toMatch(/^Merging and releasing/);
    expect(c6.commands).toEqual([
      'gh pr merge',
      'npm publish',
      'pnpm publish',
      'yarn publish',
      'yarn npm publish',
      'bun publish',
      'gh release create',
      'gh workflow run',
    ]);
    expect(rules.find((r) => r.id === 'C8')?.text).toBe(
      'Raising again a proposal the user rejected.',
    );
    // 0.3's "outside the intent and spec" is gone: a departure from the plan is said, not stopped
    expect(rules.some((r) => /intent and spec/.test(r.text))).toBe(false);
  });

  it('the harness changelog has a line for every unit of 0.3.2 (022 S-29, V-11)', () => {
    const t = readFileSync(join(HARNESS, 'CHANGELOG.md'), 'utf8');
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

  it('templates and the specs and plans of this repository pass their schemas (design §4)', () => {
    const schemas = loadSchemas(HARNESS);
    const files = [
      'harness/templates/intent.md',
      'harness/templates/spec.md',
      'harness/templates/plan.md',
      'harness/templates/knowledge.md',
      ...readdirSync(join(ROOT, '.agents/spec'), { recursive: true })
        .map((f) => String(f).replaceAll('\\', '/'))
        .filter((f) => /(^|\/)(spec|plan(-\d+)?)\.md$/.test(f))
        .map((f) => `.agents/spec/${f}`),
    ];
    expect(files.filter((f) => f.includes('plan-')).length).toBeGreaterThan(0);
    for (const f of files) {
      const s = schemaFor(f);
      expect(s, f).not.toBeNull();
      expect(validateFile(schemas.get(s!.schema)!, join(ROOT, f)), f).toEqual([]);
    }
    // a plan's agreed line holds the person's words; approvals and waivers are gone (spec 025 R-3)
    const plan = schemas.get('plan')!;
    expect(plan({ spec: '025', from: 'R-1', agreed: { at: '2026-11-30', words: '진행' } })).toBe(
      true,
    );
    expect(plan({ spec: '025', from: 'R-1', agreed: { at: '2026-11-30' } })).toBe(false);
    for (const name of ['intent', 'spec', 'plan']) {
      const text = readFileSync(join(HARNESS, 'templates', `${name}.md`), 'utf8');
      for (const old of ['approvals', 'waivers', 'rev:', 'W-', 'A-n', 'summary_for_user'])
        expect(text, `${name}: ${old}`).not.toContain(old);
    }
    const intent = schemas.get('intent')!;
    expect(intent({ slug: 'x', status: 'adopted' })).toBe(true);
    expect(intent({ slug: 'x', status: 'approved' })).toBe(false);
  });

  it('the audit and history templates are reduced to risk and to decisions (spec 025 R-6)', () => {
    const audit = readFileSync(join(HARNESS, 'templates/audit.md'), 'utf8');
    for (const r of ['비밀', '레드라인', '비가역 변경', '확인되지 않은 검사'])
      expect(audit).toContain(r);
    for (const old of ['1차 감사', '2차 감사', 'first:', 'second:', 'SHA 대응', '단계별 판정'])
      expect(audit, old).not.toContain(old);
    const history = readFileSync(join(HARNESS, 'templates/history.md'), 'utf8');
    expect(history).toContain('decisions:');
    expect(history).toContain('## 재개 지점');
    expect(history).not.toContain('건너뛴 단계');
  });
});
