import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

export const BENCH_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_DIR = path.resolve(BENCH_DIR, '../..');
export const DISPATCH_DIR = path.join(REPO_DIR, 'apps/dispatch');
export const RESULTS_DIR = path.join(BENCH_DIR, 'results');

/** Pinned MCP servers from this package's node_modules, never `npx …@latest`: runs must be comparable. */
const pkgDir = (name: string) => path.dirname(require.resolve(`${name}/package.json`));
export const PLAYWRIGHT_MCP = path.join(pkgDir('@playwright/mcp'), 'cli.js');

export function packageVersion(name: string): string {
  return (require(`${name}/package.json`) as { version: string }).version;
}
