import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@webmcp-in-practice/webmcp-kit'],
  poweredByHeader: false,
  // No Next.js badge in the corner: the apps appear in screenshots and live demos (no logos)
  devIndicators: false,
  // The slides register tools with `.catch(console.error)`. StrictMode's dev-only double mount aborts the first
  // registration, which rejects with an AbortError and lights up the dev overlay during live demos.
  reactStrictMode: false,
  // Fixed "today" (a Wednesday): the seed and every relative day ("Thursday", "next week") resolve against it.
  env: { APP_TODAY: process.env.APP_TODAY ?? '2026-12-09' },
  // Contract tests build into .next-test, so they never replace the build the demo servers are running.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // The audit log is for people: WebMCP's permissions policy turns page tools off there.
  async headers() {
    return [{ source: '/audit', headers: [{ key: 'Permissions-Policy', value: 'tools=()' }] }];
  },
};

export default nextConfig;
