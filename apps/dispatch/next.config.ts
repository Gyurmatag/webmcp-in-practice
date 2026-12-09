import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@webmcp-in-practice/webmcp-kit'],
  poweredByHeader: false,
  // No Next.js badge in the corner: the apps appear in screenshots and live demos (no logos)
  devIndicators: false,
  // Off since the rehearsals. The tool hook no longer logs the AbortError of StrictMode's dev-only double mount,
  // so this can go after the talk (check the dev overlay on every route first).
  reactStrictMode: false,
  // Fixed "today" (a Wednesday): the seed and every relative day ("Thursday", "next week") resolve against it.
  env: { APP_TODAY: process.env.APP_TODAY ?? '2026-12-09' },
};

export default nextConfig;
