import type { NextConfig } from "next";

// Static security headers for every response. The Content-Security-Policy is
// per-request (it carries a nonce), so it is set in src/proxy.ts instead.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Agent instructions live in the workspace AGENTS.md / CLAUDE.md; stop
  // `next dev` writing a competing AGENTS.md into this project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Dev only: `next dev` refuses its scripts to hosts other than localhost, so
  // a page opened at 127.0.0.1 never hydrates. No effect on production.
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
