import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  generateBuildId: async () =>
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || "airesumetailor-static-v1",
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'airesumetailor.com',
      },
    ],
  },
  async headers() {
    // ART-058: anonymous-HTML edge caching for public marketing/content routes.
    // These routes render the same HTML for signed-out visitors; personalised
    // state is loaded client-side / via /api, never baked into this HTML.
    // Auth/account/API routes are deliberately NOT listed, so they are never
    // shared-cached. `Vary: Cookie` plus the CDN rule documented in
    // docs/art-058-caching.md (bypass on auth cookies) keeps a signed-in
    // response out of the shared cache. See that doc for the dashboard steps
    // that cannot be expressed in code (Cloudflare Cache Rule / Vercel).
    const anonymousHtmlCache = {
      key: 'Cache-Control',
      value: 'public, s-maxage=300, stale-while-revalidate=86400',
    };
    const anonymousRoutes = [
      '/',
      '/pricing',
      '/blog',
      '/blog/:path*',
      '/keywords',
      '/keywords/:path*',
      '/futureproof',
      '/futureproof/:path*',
      '/alternatives',
      '/alternatives/:path*',
      '/vs/:path*',
      '/templates',
      '/ats-format-guide',
      '/cover-letter',
      '/linkedin',
      '/sample-result',
      '/faq',
      '/agents',
      '/tools',
      '/tools/:path*',
      '/resume-checker',
      '/resume-optimizer',
      '/free-audit',
    ];
    return [
      ...anonymousRoutes.map((source) => ({
        source,
        headers: [anonymousHtmlCache, { key: 'Vary', value: 'Cookie' }],
      })),
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on'
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload'
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY'
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin'
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()'
          },
          {
            key: 'Link',
            value: '</llms.txt>; rel="describedby"; type="text/plain", </.well-known/agent.json>; rel="service-desc"; type="application/json", </openapi.json>; rel="describedby"; type="application/openapi+json"'
          }
        ],
      },
    ]
  }
};

export default nextConfig;