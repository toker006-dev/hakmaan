import type { NextConfig } from 'next';

// The build makes plain files in `out/`. worker/index.ts handles shop links and /api; `npm run dev` passes those on to `npm run dev:api`.
const nextConfig: NextConfig =
  process.env.NODE_ENV === 'production'
    ? { output: 'export' }
    : {
        devIndicators: false,
        rewrites: async () => [
          { source: '/s/:slug', destination: '/s' },
          { source: '/api/:path*', destination: 'http://localhost:8787/api/:path*' },
        ],
      };

export default nextConfig;
