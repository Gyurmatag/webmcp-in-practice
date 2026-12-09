// Run before `opennextjs-cloudflare build` (the apps' build:cf and deploy:cf). That build runs `next build` with
// DEMO_PUBLIC=1, which replaces the app's .next: in the main checkout, that is the build the local demo servers and
// the benchmark run from. So it refuses there; build and deploy from a separate git worktree instead:
//
//   git worktree add .demo/wt-deploy main && cd .demo/wt-deploy && pnpm install && cd apps/cinema && pnpm deploy:cf
//
// CF_BUILD_HERE=1 skips the check (for a checkout that runs no local demo).
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const own = git('rev-parse', '--absolute-git-dir');
const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
if (own === common && process.env.CF_BUILD_HERE !== '1') {
  console.error(
    'build:cf would replace this app\'s .next, which the local demo runs from (this is the main checkout).\n' +
      'Build and deploy the public demo from a separate worktree: git worktree add .demo/wt-deploy main\n' +
      '(or set CF_BUILD_HERE=1 if this checkout runs no local demo).',
  );
  process.exit(1);
}
