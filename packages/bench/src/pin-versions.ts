/**
 * node src/pin-versions.ts <results dir>
 *
 * Adds the versions block to a finished run's meta.json (its last session, when it has none) and rewrites its
 * results_summary.txt. Refuses when the installed versions differ from what the run recorded itself (the session's
 * fields and the Chrome of its runs). The WebMCP spec revision is the one current when that session started.
 */
import fs from 'node:fs';
import path from 'node:path';
import { writeSummary } from './summarize.ts';
import { collectVersions, printVersions, type Versions } from './versions.ts';

const dir = path.resolve(process.argv[2] ?? '');
const metaPath = path.join(dir, 'meta.json');
if (!process.argv[2] || !fs.existsSync(metaPath)) {
  console.error('usage: node src/pin-versions.ts <results dir with meta.json>');
  process.exit(2);
}
type Session = { started_at: string; model?: string | null; claude_cli?: string | null; node?: string; playwright_mcp?: string; playwright_core?: string; git_commit?: string; versions?: Versions };
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { app?: string; sessions: Session[] };
const session = meta.sessions.at(-1)!;
if (session.versions) {
  console.log(`${metaPath} already has a versions block`);
} else {
  const v = await collectVersions({ model: session.model ?? null, app: meta.app, at: new Date(session.started_at) });
  // Only pin what the run itself recorded the same way: the session's fields and the Chrome of its runs
  const runChrome = new Set(
    fs.existsSync(path.join(dir, 'runs'))
      ? fs.readdirSync(path.join(dir, 'runs')).filter((f) => /^t\d+-.*\.json$/.test(f)).map((f) => (JSON.parse(fs.readFileSync(path.join(dir, 'runs', f), 'utf8')) as { chrome?: string }).chrome)
      : [],
  );
  const mismatches = [
    session.claude_cli && session.claude_cli.replace(/\s*\(Claude Code\)\s*$/, '') !== v.claude_code && `Claude Code ${session.claude_cli} → ${v.claude_code}`,
    session.node && session.node !== v.node && `Node ${session.node} → ${v.node}`,
    session.playwright_mcp && session.playwright_mcp !== v.playwright_mcp && `Playwright MCP ${session.playwright_mcp} → ${v.playwright_mcp}`,
    session.playwright_core && session.playwright_core !== v.playwright && `Playwright ${session.playwright_core} → ${v.playwright}`,
    session.git_commit && session.git_commit !== v.app_commit && `commit ${session.git_commit} → ${v.app_commit}`,
    ...[...runChrome].filter((c) => c && !v.chrome?.endsWith(c.replace(/^Chrome\//, ''))).map((c) => `Chrome ${c} → ${v.chrome}`),
  ].filter(Boolean);
  if (mismatches.length) {
    console.error(`Not pinned: the installed versions changed since the run (${mismatches.join('; ')}).`);
    process.exit(1);
  }
  session.versions = { ...v, pinned_after_run: `added ${v.collected_at.slice(0, 16)}Z after the run; installed versions unchanged since it` };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  console.log(`${metaPath}: versions block added`);
}
writeSummary(dir);
printVersions(session.versions!);
