import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { actionsOf, reportLines } from '../lib/gate-refresh.js';
import { GATE_SCRIPT } from '../lib/gate-script.js';
import { BACK, EXIT, type Prompter } from '../lib/prompter.js';
import {
  configureGates,
  fileAreas,
  fileGates,
  gateRows,
  REFRESH_LIST,
  writeRefreshList,
} from './configure.js';
import { hookTool } from './install.js';

const GATES = '.agents/harness/gates.yaml';

/** The gates as the project has them now: name, command, source, areas and stages, in order; the areas; what runs them. */
export function formatGates(root: string): string {
  const path = join(root, GATES);
  if (!existsSync(path)) return '  no gates.yaml — run `reins install`';
  const text = readFileSync(path, 'utf8');
  const gates = fileGates(text);
  const lines = gates.length
    ? gates.map(
        (g, i) =>
          `  ${String(i + 1).padStart(2)}. ${g.name.padEnd(18)} ${g.cmd}   (${g.from ?? 'written by hand'})${g.optional ? '  optional — not in the hooks' : ''}  [${g.areas?.length ? `areas: ${g.areas.join(', ')}` : 'always'}${g.on?.length ? `; on: ${g.on.join(', ')}` : ''}]`,
      )
    : ['  no gates'];
  const areas = Object.entries(fileAreas(text));
  lines.push(
    areas.length
      ? `  areas: ${areas.map(([n, globs]) => `${n} (${globs.join(', ')})`).join('; ')}`
      : '  areas: none — every gate always runs',
  );
  const tool = hookTool(root);
  lines.push(
    `  hook tool: ${tool ?? 'none found'}`,
    `  gate script: ${existsSync(join(root, GATE_SCRIPT)) ? GATE_SCRIPT : 'none (no required gate)'}`,
  );
  return lines.join('\n');
}

/**
 * Run the discovery again, show every gate and candidate with its state (024 S-11), leave the same list in
 * `.loctx/gates-refresh.md`, and let the user pick what to add, remove or replace (S-13). Nothing is written
 * to gates.yaml unless something is picked. Returns `exit` when the user left with Ctrl-C.
 */
export async function refreshGates(root: string, prompter: Prompter): Promise<'done' | 'exit'> {
  const rows = gateRows(root);
  if (!rows) {
    prompter.note('no gates.yaml — run `reins install`');
    return 'done';
  }
  writeRefreshList(root, rows);
  prompter.note([...reportLines(rows), `(the same list: ${REFRESH_LIST})`].join('\n'));
  const options = rows.flatMap((r) =>
    actionsOf(r).map((a) => ({
      value: `${a}:${r.name}`,
      label: `${a} ${r.name}`,
      hint: a === 'replace' ? `${r.cmd} → ${r.found!.cmd}` : r.cmd,
    })),
  );
  const picked = await prompter.multiselect<string>({
    message: 'What to apply to gates.yaml (nothing is changed unless picked)',
    options,
    initial: [],
  });
  if (picked === EXIT) return 'exit';
  if (picked === BACK || picked.length === 0) {
    prompter.note('gates: nothing changed');
    return 'done';
  }
  // remove and replace of one gate together: the removal wins
  const names = new Map<string, string>();
  for (const p of picked) {
    const name = p.slice(p.indexOf(':') + 1);
    if (!names.has(name) || p.startsWith('remove:')) names.set(name, p);
  }
  const r = configureGates({ cwd: root, refresh: true, apply: [...names.values()] });
  prompter.note(
    r.refused
      ? `not changed: ${r.refused}`
      : `gates: ${r.applied?.join(', ')} — gates.yaml written; commit it (the gate script reads it, the hook line stays)`,
  );
  return 'done';
}

/** The gates item of the config screen: see the gates, find them again, add subdirectory proposals. */
export async function gatesScreen(root: string, prompter: Prompter): Promise<'back' | 'exit'> {
  for (;;) {
    prompter.note(formatGates(root));
    const v = await prompter.select<string>({
      message: 'Gates',
      options: [
        { value: 'back', label: '< Configuration' },
        {
          value: 'refresh',
          label: 'refresh',
          hint: 'find the gates again, see each state, pick what to apply',
        },
        { value: 'add', label: 'add subdirectory proposals' },
        { value: 'areas', label: 'areas', hint: 'pick the areas a gate runs for (none: always)' },
      ],
    });
    if (v === EXIT) return 'exit';
    if (v === BACK || v === 'back') return 'back';
    if (v === 'refresh') {
      if ((await refreshGates(root, prompter)) === 'exit') return 'exit';
      continue;
    }
    if (v === 'areas') {
      if ((await areasScreen(root, prompter)) === 'exit') return 'exit';
      continue;
    }
    const { available } = configureGates({ cwd: root });
    if (available.length === 0) {
      prompter.note('no subdirectory proposals left');
      continue;
    }
    const picked = await prompter.multiselect<string>({
      message: 'Subdirectory gates to add',
      options: available.map((g) => ({ value: g.name, label: g.name, hint: g.cmd })),
      initial: [],
    });
    if (picked === EXIT) return 'exit';
    if (picked === BACK || picked.length === 0) continue;
    const r = configureGates({ cwd: root, add: picked });
    prompter.note(r.refused ? `not changed: ${r.refused}` : `gates: added ${r.added.join(', ')}`);
  }
}

/** Pick a gate, then the areas it runs for (spec 025 R-5); nothing picked: it always runs. */
async function areasScreen(root: string, prompter: Prompter): Promise<'done' | 'exit'> {
  const path = join(root, GATES);
  if (!existsSync(path)) {
    prompter.note('no gates.yaml — run `reins install`');
    return 'done';
  }
  const text = readFileSync(path, 'utf8');
  const gates = fileGates(text);
  const areas = fileAreas(text);
  if (!gates.length || !Object.keys(areas).length) {
    prompter.note(
      gates.length
        ? 'no areas in gates.yaml — define one with `reins config gates --define-area <name>=<glob,…>`'
        : 'no gates',
    );
    return 'done';
  }
  const gate = await prompter.select<string>({
    message: 'Which gate',
    options: gates.map((g) => ({
      value: g.name,
      label: g.name,
      hint: g.areas?.length ? `areas: ${g.areas.join(', ')}` : 'always',
    })),
  });
  if (gate === EXIT) return 'exit';
  if (gate === BACK) return 'done';
  const picked = await prompter.multiselect<string>({
    message: `Areas ${gate} runs for (none: always)`,
    options: Object.entries(areas).map(([n, globs]) => ({
      value: n,
      label: n,
      hint: globs.join(', '),
    })),
    initial: gates.find((g) => g.name === gate)?.areas ?? [],
  });
  if (picked === EXIT) return 'exit';
  if (picked === BACK) return 'done';
  const r = configureGates({ cwd: root, area: [`${gate}=${picked.join(',')}`] });
  prompter.note(
    r.refused
      ? `not changed: ${r.refused}`
      : `gates: ${r.set?.join('; ')} — gates.yaml written; commit it on its own`,
  );
  return 'done';
}
