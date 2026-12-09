import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@webmcp-in-practice/webmcp-kit'],
  poweredByHeader: false,
  // No Next.js badge in the corner: the apps appear in screenshots and live demos (no logos)
  devIndicators: false,
  // As in the cinema: off since the rehearsals. The tool hook no longer logs the AbortError of StrictMode's double
  // mount, so this can go after the talk.
  reactStrictMode: false,
  // Fixed "today": the seed and every relative period ("last month") resolve against it.
  env: { APP_TODAY: process.env.APP_TODAY ?? '2026-12-09' },
  // Contract tests build into .next-test, so they never replace the build the demo servers are running.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
};

export default nextConfig;
