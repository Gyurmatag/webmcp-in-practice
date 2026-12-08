/**
 * pnpm demo:start: production builds of both apps (built first if missing or older than the sources), fresh
 * seeds, on fixed ports: cinema :3000, bank :3001, and a second cinema on :3002 for the UI-automation side of
 * live demo 1. Stays in the foreground; Ctrl-C stops all three. Add --build to rebuild anyway.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildApp, hasBuild, resetApp, startApp, type AppName, type AppServer } from '../app.ts';
import { REPO_DIR } from '../paths.ts';
import { answers, DEMO_APPS, DEMO_DIR, url } from './config.ts';

const SOURCES: Record<AppName, string[]> = {
  dispatch: ['apps/dispatch/src', 'apps/dispatch/package.json', 'apps/dispatch/next.config.ts', 'packages/webmcp-kit/src'],
  bank: ['apps/bank/src', 'apps/bank/package.json', 'apps/bank/next.config.ts', 'packages/webmcp-kit/src'],
  cinema: ['apps/cinema/src', 'apps/cinema/package.json', 'apps/cinema/next.config.ts', 'packages/webmcp-kit/src'],
};

/** The newest modification time under these paths. */
function newest(paths: string[]): number {
  let latest = 0;
  const visit = (p: string) => {
    const stat = fs.statSync(p, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of fs.readdirSync(p)) visit(path.join(p, name));
    else latest = Math.max(latest, stat.mtimeMs);
  };
  for (const p of paths) visit(path.join(REPO_DIR, p));
  return latest;
}

function buildIsStale(app: AppName): string | null {
  if (!hasBuild(app)) return 'no build yet';
  const built = fs.statSync(path.join(REPO_DIR, `apps/${app}/.next/BUILD_ID`)).mtimeMs;
  return newest(SOURCES[app]) > built ? 'sources changed since the last build' : null;
}

const log = (s: string) => console.log(s);

for (const { port, label } of DEMO_APPS) {
  if (await answers(url(port))) {
    console.error(`Port ${port} (${label}) is in use: ${url(port)} answers. Stop that server (a dev server, or an earlier pnpm demo:start) and try again.`);
    process.exit(1);
  }
}

for (const app of new Set(DEMO_APPS.map((a) => a.app))) {
  const reason = process.argv.includes('--build') ? '--build' : buildIsStale(app);
  if (reason) {
    log(`apps/${app}: ${reason}.`);
    await buildApp(log, app);
  } else log(`apps/${app}: the build is up to date.`);
}

fs.mkdirSync(path.join(DEMO_DIR, 'logs'), { recursive: true });
const servers: AppServer[] = [];
const stopAll = async () => {
  await Promise.all(servers.map((s) => s.stop()));
};
try {
  for (const a of DEMO_APPS) {
    // A fresh database file every start; the reset below seeds it.
    for (const suffix of ['', '-shm', '-wal']) fs.rmSync(a.dbPath + suffix, { force: true });
    servers.push(await startApp({ app: a.app, port: a.port, dbPath: a.dbPath, logPath: a.logPath }));
    await resetApp(url(a.port));
  }
} catch (e) {
  await stopAll();
  console.error(`Could not start the demo servers: ${(e as Error).message}`);
  process.exit(1);
}

const start: Record<AppName, string> = { dispatch: '/board', bank: '/loans/apply', cinema: '/' };
log('\nDemo servers are up (production builds, fresh seeds, APP_TODAY 2026-12-09):');
for (const a of DEMO_APPS) log(`  ${a.label.padEnd(26)} ${url(a.port, start[a.app])}`);
log(`Databases and logs: ${path.relative(REPO_DIR, DEMO_DIR)}/`);
log('Next: pnpm demo:chrome (and pnpm demo:chrome:ui for live demo 1). pnpm demo:reset reseeds. Ctrl-C stops the servers.\n');

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    log('\nStopping the demo servers…');
    await stopAll();
    process.exit(0);
  });
}

// Say so at once if a server stops answering (it crashed, or its port was taken over).
const down = new Set<number>();
setInterval(async () => {
  for (const a of DEMO_APPS) {
    const up = await answers(url(a.port, '/api/dev/state'));
    if (!up && !down.has(a.port)) log(`!! ${a.label} on :${a.port} stopped answering; see ${path.relative(REPO_DIR, a.logPath)}`);
    if (up && down.has(a.port)) log(`${a.label} on :${a.port} answers again.`);
    if (up) down.delete(a.port);
    else down.add(a.port);
  }
}, 10_000);
