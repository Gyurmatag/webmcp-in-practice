import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@webmcp-in-practice/webmcp-kit', '@webmcp-in-practice/cloudflare-kit'],
  poweredByHeader: false,
  // No Next.js badge in the corner: the apps appear in screenshots and live demos (no logos)
  devIndicators: false,
  // Off since the rehearsals. The tool hook no longer logs the AbortError of StrictMode's dev-only double mount,
  // so this can go after the talk (check the dev overlay on every route first).
  reactStrictMode: false,
  // Fixed "today" (a Wednesday): the seed and every relative day ("Thursday", "next week") resolve against it.
  // DEMO_PUBLIC=1 (the Cloudflare build): the "made-up data" notice on every page
  env: { APP_TODAY: process.env.APP_TODAY ?? '2026-12-09', DEMO_PUBLIC: process.env.DEMO_PUBLIC ?? '' },
  // Contract tests build into .next-test, so they never replace the build the demo servers are running.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // The audit log is for people: WebMCP's permissions policy turns page tools off there.
  async headers() {
    return [{ source: '/audit', headers: [{ key: 'Permissions-Policy', value: 'tools=()' }] }];
  },
};

export default nextConfig;
