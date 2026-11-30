/**
 * AGENTS.md managed blocks (design §5): `<!-- reins:begin <name> v=X -->` … `<!-- reins:end <name> -->`.
 * The tool owns what is inside; everything outside belongs to the project.
 */
export interface Block {
  name: string;
  version: string;
  body: string; // full text including both markers
}

const BLOCK_RE = /<!-- reins:begin ([a-z-]+) v=([^ ]+) -->[\s\S]*?<!-- reins:end \1 -->/g;
const OVERRIDE_RE = /<!-- reins:override ([a-z-]+) -->/g;

export function parseBlocks(text: string): Block[] {
  return [...text.matchAll(BLOCK_RE)].map((m) => ({
    name: m[1] ?? '',
    version: m[2] ?? '',
    body: m[0],
  }));
}

export function overrides(text: string): Set<string> {
  return new Set([...text.matchAll(OVERRIDE_RE)].map((m) => m[1] ?? ''));
}

/** The first `## ` heading inside a block, e.g. "Workflow". */
function headingOf(block: Block): string | null {
  return /^## (.+)$/m.exec(block.body)?.[1]?.trim() ?? null;
}

/** Text with every managed block removed — what the project wrote. */
function outside(text: string): string {
  return text.replace(BLOCK_RE, '');
}

/** The project already has this block's `## <heading>` outside any managed block (applyBlocks leaves such a block out). */
export function hasOwnSection(text: string, block: Block): boolean {
  const h = headingOf(block);
  return h !== null && new RegExp(`^## ${h}\\s*$`, 'm').test(outside(text));
}

export interface BlockResult {
  text: string;
  inserted: string[];
  replaced: string[];
  /** reins blocks the source no longer provides, taken out (design §5) */
  removed: string[];
  /** the blocks were put back in the source's order */
  moved: boolean;
  skipped: { name: string; why: string }[];
}

/** Cut `body` out of `text`, leaving one blank line between what was before and after it. */
function cut(text: string, body: string): string {
  const i = text.indexOf(body);
  if (i < 0) return text;
  const before = text.slice(0, i).replace(/\n+$/, '');
  const after = text.slice(i + body.length).replace(/^\n+/, '');
  if (!before) return after;
  if (!after) return `${before}\n`;
  return `${before}\n\n${after}`;
}

/** Where the blocks go when none is there yet: after the first H1, else at the top. */
function anchorAt(text: string): number {
  const h1 = /^# .*$/m.exec(text);
  return h1 ? h1.index + h1[0].length : 0;
}

const SLOT = '\u0000reins-blocks\u0000';

/**
 * Put the upstream blocks into an AGENTS.md (design §5). Blocks the source no longer provides are taken
 * out; existing blocks are brought up to date; new ones are added; then every managed block stands together,
 * in the source's order (delegation first), where the first of them stood — or after the first H1 when there
 * was none. An overridden block is left alone where it is; a block whose heading the project already has
 * outside any block is skipped (the project section stands in for it). Text outside the blocks is not changed, except for the
 * blank lines where a block was taken out.
 */
export function applyBlocks(text: string, upstream: Block[]): BlockResult {
  const res: BlockResult = {
    text,
    inserted: [],
    replaced: [],
    removed: [],
    moved: false,
    skipped: [],
  };
  const over = overrides(text);
  const names = new Set(upstream.map((b) => b.name));
  // 1. what the source no longer provides goes (an overridden one is the project's)
  for (const b of parseBlocks(res.text)) {
    if (names.has(b.name)) continue;
    if (over.has(b.name)) {
      res.skipped.push({
        name: b.name,
        why: 'overridden by the project; reins no longer ships it',
      });
      continue;
    }
    res.text = cut(res.text, b.body);
    res.removed.push(b.name);
  }
  // 2. which blocks stand, with their new text, in the source's order
  const present = new Map(parseBlocks(res.text).map((b) => [b.name, b]));
  const placed: Block[] = [];
  for (const b of upstream) {
    if (over.has(b.name)) {
      res.skipped.push({ name: b.name, why: 'overridden by the project' });
      continue;
    }
    const cur = present.get(b.name);
    if (cur) {
      if (cur.body !== b.body) res.replaced.push(b.name);
      placed.push(b);
      continue;
    }
    if (hasOwnSection(res.text, b)) {
      res.skipped.push({
        name: b.name,
        why: `the project already has a "## ${headingOf(b)}" section — it stands in for the block; remove it to have reins place the block`,
      });
      continue;
    }
    res.inserted.push(b.name);
    placed.push(b);
  }
  // 3. all of them together, where the first one stood
  const mine = [...present.values()].filter((b) => placed.some((p) => p.name === b.name));
  const first = mine
    .map((b) => ({ b, at: res.text.indexOf(b.body) }))
    .toSorted((x, y) => x.at - y.at)[0];
  let slotted: string;
  if (first) {
    slotted = res.text.replace(first.b.body, () => SLOT);
    for (const b of mine) if (b !== first.b) slotted = cut(slotted, b.body);
  } else {
    const at = anchorAt(res.text);
    slotted = `${res.text.slice(0, at)}\n\n${SLOT}\n\n${res.text.slice(at)}`;
  }
  const i = slotted.indexOf(SLOT);
  const before = slotted.slice(0, i).replace(/\n+$/, '');
  const after = slotted.slice(i + SLOT.length).replace(/^\n+/, '');
  const group = placed.map((b) => b.body).join('\n\n');
  const next = `${before ? `${before}\n\n` : ''}${group}${after ? `\n\n${after}` : '\n'}`;
  if (placed.length) {
    // moved: the same blocks, with the same text, stood elsewhere or in another order
    const same = res.inserted.length === 0 && res.replaced.length === 0 && res.removed.length === 0;
    res.moved = same && next !== text;
    res.text = next;
  }
  return res;
}

export interface SectionSwap {
  text: string;
  swapped: string[]; // block names
  removed: string; // the project's original sections, kept by the caller
}

/**
 * Migrate's half of the managed-block story (design §7): a project section whose heading an upstream block
 * owns (`## Workflow`, `## Skills`, `## Language`) is replaced by that block. The section runs from its
 * heading to the next heading of the same or a higher level. The originals are returned so nothing is lost.
 */
export function swapSections(text: string, upstream: Block[]): SectionSwap {
  let out = text;
  const swapped: string[] = [];
  const removed: string[] = [];
  const present = new Set(parseBlocks(text).map((b) => b.name));
  for (const b of upstream) {
    if (present.has(b.name)) continue;
    const h = headingOf(b);
    if (!h) continue;
    const re = new RegExp(`^## ${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm');
    const m = re.exec(out);
    if (!m) continue;
    const start = m.index;
    const rest = out.slice(start + m[0].length);
    // a section ends at the next heading of the same or higher level, or where a managed block begins
    const next = /^(?:#{1,2} |<!-- reins:begin )/m.exec(rest);
    const end = next ? start + m[0].length + next.index : out.length;
    removed.push(out.slice(start, end).trimEnd());
    out = `${out.slice(0, start)}${b.body}\n\n${out.slice(end).replace(/^\n+/, '')}`.replace(
      /\n{3,}/g,
      '\n\n',
    );
    swapped.push(b.name);
  }
  return { text: out.replace(/\s*$/, '\n'), swapped, removed: removed.join('\n\n') };
}
