import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ['@muxledger/base', '@muxledger/stellar'],
  agentRules: false,
  // The default is 'security', which makes `next dev` write an AGENTS.md.
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: '/:path*',
        // The Content-Security-Policy differs per request, so src/proxy.ts sets it.
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
