import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyBlocks, parseBlocks } from '../src/lib/blocks.js';
import { renderBlocks } from '../src/lib/agents-md.js';

/** The names of the managed blocks of a text, in order. */
const order = (text: string) => parseBlocks(text).map((b) => b.name);
/** The text outside the managed blocks, blank lines evened out. */
const outsideOf = (text: string) =>
  text
    .replace(/<!-- reins:begin ([a-z-]+) v=[^ ]+ -->[\s\S]*?<!-- reins:end \1 -->/g, '')
    .replace(/\n{2,}/g, '\n\n')
    .trim();

const UP = parseBlocks(`<!-- reins:begin notice v=0.1.0 -->
> generated
<!-- reins:end notice -->

<!-- reins:begin workflow v=0.1.0 -->
## Workflow
- loop
<!-- reins:end workflow -->`);

describe('AGENTS.md managed blocks (design §5)', () => {
  it('puts new blocks together after the H1, in the source order, then is idempotent', () => {
    const first = applyBlocks('# AGENTS.md\n\n## Project\nx\n', UP);
    expect(first.inserted).toEqual(['notice', 'workflow']);
    expect(order(first.text)).toEqual(['notice', 'workflow']);
    expect(first.text.indexOf('reins:begin workflow')).toBeLessThan(
      first.text.indexOf('## Project'),
    );
    const second = applyBlocks(first.text, UP);
    expect(second.text).toBe(first.text);
    expect(second.inserted).toEqual([]);
  });
  it('replaces an outdated block in place and leaves the project text alone', () => {
    const old =
      '# A\n\n## Project\nmine\n\n<!-- reins:begin workflow v=0.0.9 -->\n## Workflow\nold\n<!-- reins:end workflow -->\n';
    const r = applyBlocks(old, UP);
    expect(r.replaced).toEqual(['workflow']);
    expect(r.text).toContain('## Project\nmine');
    expect(r.text).not.toContain('old');
  });
  it('skips a block when the project already has that heading, and honours overrides', () => {
    const r = applyBlocks('# A\n\n## Workflow\nours\n', UP);
    expect(r.skipped.map((s) => s.name)).toEqual(['workflow']);
    const o = applyBlocks('# A\n<!-- reins:override notice -->\n', UP);
    expect(o.skipped.find((s) => s.name === 'notice')?.why).toMatch(/overridden/);
  });
});

describe('migrate swaps project sections for managed blocks', () => {
  it('replaces ## Workflow up to the next ## heading and returns the original', async () => {
    const { swapSections } = await import('../src/lib/blocks.js');
    const text =
      '# A\n\n## Project\nmine\n\n## Workflow\n- old rule\n### detail\nx\n\n## Language\nen\n';
    const r = swapSections(text, UP);
    expect(r.swapped).toEqual(['workflow']);
    expect(r.text).toContain('reins:begin workflow');
    expect(r.text).toContain('## Project\nmine');
    expect(r.text).toContain('## Language\nen');
    expect(r.text).not.toContain('old rule');
    expect(r.removed).toBe('## Workflow\n- old rule\n### detail\nx');
    expect(swapSections(r.text, UP).swapped).toEqual([]); // idempotent
  });
});

describe('a swapped section never swallows a managed block that follows it', () => {
  it('stops at a block marker', async () => {
    const { swapSections, parseBlocks: pb } = await import('../src/lib/blocks.js');
    const text =
      '# A\n\n## Workflow\nold\n\n<!-- reins:begin notice v=0.1.0 -->\n> generated\n<!-- reins:end notice -->\n';
    const r = swapSections(text, UP);
    expect(
      pb(r.text)
        .map((b) => b.name)
        .toSorted(),
    ).toEqual(['notice', 'workflow']);
    expect(r.removed).toBe('## Workflow\nold');
  });
});

const V4 = parseBlocks(`<!-- reins:begin delegation v=0.4.0 -->
## Delegation
table
<!-- reins:end delegation -->

<!-- reins:begin people v=0.4.0 -->
## What people do
five
<!-- reins:end people -->

<!-- reins:begin notice v=0.4.0 -->
> generated
<!-- reins:end notice -->`);

describe('blocks the source no longer ships, and the order (design §5, spec 025 R-2, R-9)', () => {
  const old03 = [
    '# AGENTS.md',
    '',
    '<!-- reins:begin notice v=0.3.0 -->\n> old notice\n<!-- reins:end notice -->',
    'Intro of the project.',
    '',
    '## Project',
    'mine',
    '',
    '<!-- reins:begin flow v=0.3.0 -->\n## Flow\n1. roadmap\n<!-- reins:end flow -->',
    '',
    '<!-- reins:begin delegation v=0.3.0 -->\n## Delegation\nold table\n<!-- reins:end delegation -->',
    '',
    '## Red lines',
    '- keep',
    '',
    '<!-- reins:begin stops v=0.3.0 -->\n## When to stop and ask\nold\n<!-- reins:end stops -->',
    '',
  ].join('\n');

  it('takes out the blocks it no longer ships and leaves the project text alone', () => {
    const r = applyBlocks(old03, V4);
    expect(r.removed).toEqual(['flow', 'stops']);
    expect(r.text).not.toContain('reins:begin flow');
    expect(r.text).not.toContain('## When to stop and ask');
    expect(outsideOf(r.text)).toBe(outsideOf(old03));
    expect(r.text).toContain('## Red lines\n- keep');
  });

  it('stands every block together where the first one stood, delegation first; idempotent', () => {
    const r = applyBlocks(old03, V4);
    expect(order(r.text)).toEqual(['delegation', 'people', 'notice']);
    expect(r.inserted).toEqual(['people']);
    expect(r.replaced).toEqual(['delegation', 'notice']);
    // where the notice stood, right after the H1, and before the project's own text
    expect(r.text.startsWith('# AGENTS.md\n\n<!-- reins:begin delegation v=0.4.0 -->')).toBe(true);
    expect(r.text.indexOf('reins:end notice')).toBeLessThan(
      r.text.indexOf('Intro of the project.'),
    );
    const again = applyBlocks(r.text, V4);
    expect(again.text).toBe(r.text);
    expect([...again.inserted, ...again.replaced, ...again.removed]).toEqual([]);
    expect(again.moved).toBe(false);
  });

  it('moves a delegation block found further down to the front, nothing else changing', () => {
    const text =
      '# A\n\n' +
      V4[1]!.body +
      '\n\n## Project\nmine\n\n' +
      V4[2]!.body +
      '\n\n' +
      V4[0]!.body +
      '\n';
    const r = applyBlocks(text, V4);
    expect(r.moved).toBe(true);
    expect([...r.inserted, ...r.replaced, ...r.removed]).toEqual([]);
    expect(order(r.text)).toEqual(['delegation', 'people', 'notice']);
    expect(outsideOf(r.text)).toBe(outsideOf(text));
  });

  it('keeps an overridden block the source no longer ships, and says so', () => {
    const text =
      '# A\n<!-- reins:override flow -->\n\n<!-- reins:begin flow v=0.3.0 -->\nours\n<!-- reins:end flow -->\n';
    const r = applyBlocks(text, V4);
    expect(r.removed).toEqual([]);
    expect(r.text).toContain('ours');
    expect(r.skipped.find((s) => s.name === 'flow')?.why).toMatch(/overridden/);
  });

  it('on a 0.3.4 AGENTS.md (this repository’s): the four blocks, delegation first, the project sections kept', () => {
    const root = join(import.meta.dirname, '..', '..');
    const text = readFileSync(join(import.meta.dirname, 'fixtures', 'agents-md-0.3.4.md'), 'utf8');
    const doc = { schema: 'reins/bindings@2' as const, mode: 'multi' as const };
    const r = applyBlocks(text, renderBlocks(join(root, 'harness'), doc, 'ko'));
    // the project has its own "## Language" section, so no language block (design §5)
    expect(order(r.text)).toEqual(['delegation', 'people', 'layout', 'notice']);
    expect(r.removed.toSorted()).toEqual(['flow', 'records', 'settings', 'stops']);
    for (const h of [
      '## Project',
      '### Red lines',
      '## Conventions (this repository)',
      '## Language',
    ])
      expect(r.text, h).toContain(h);
    expect(outsideOf(r.text)).toBe(outsideOf(text));
    expect(applyBlocks(r.text, renderBlocks(join(root, 'harness'), doc, 'ko')).text).toBe(r.text);
  });
});
