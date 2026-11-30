import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The harness shipped with this package: `<pkg>/harness`, two levels above `cli/dist/lib`. */
export function packageHarness(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const up of ['../../../harness', '../../harness', '../harness']) {
    const p = join(here, up);
    if (existsSync(join(p, 'VERSION'))) return p;
  }
  throw new Error('reins: cannot find the packaged harness/ directory');
}

/** The version of the installed package (package.json next to `harness/`); the plugin skill pins the CLI to it. */
export function packageVersion(): string {
  const p = join(packageHarness(), '..', 'package.json');
  return (JSON.parse(readFileSync(p, 'utf8')) as { version: string }).version;
}

export function harnessVersion(dir: string): string {
  return readFileSync(join(dir, 'VERSION'), 'utf8').trim();
}

/** The skill entry points shipped with this package: `<pkg>/skills`, next to `harness/`. */
export function packageSkills(): string {
  return join(packageHarness(), '..', 'skills');
}
