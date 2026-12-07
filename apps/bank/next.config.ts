import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@webmcp-in-practice/webmcp-kit'],
  poweredByHeader: false,
  // No Next.js badge in the corner: the apps appear in screenshots and live demos (no logos)
  devIndicators: false,
  // Fixed "today": the seed and every relative period ("last month") resolve against it.
  env: { APP_TODAY: process.env.APP_TODAY ?? '2026-12-09' },
};

export default nextConfig;
