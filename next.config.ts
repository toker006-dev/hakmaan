import type { NextConfig } from 'next';

const headers = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers }],
};

export default nextConfig;
