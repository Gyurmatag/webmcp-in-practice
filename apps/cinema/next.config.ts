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
};

export default nextConfig;
