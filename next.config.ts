import type { NextConfig } from "next";
import { withScheme } from "./src/lib/webAddress";

/** Only our own pages may show this site in a frame, and browsers take each file as the type we name. */
const PAGE_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

/** The paintings and portraits keep their names when repainted, so a browser asks again after a day. */
const IMAGE_HEADERS = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];

/** Pages that belong on the main site, so the cold-link host forwards them there. */
const MAIN_SITE_PATHS = ["/", "/start", "/portal/:path*", "/admin/:path*", "/designer/:path*"];

const hostnameOf = (address: string | undefined) => (address?.trim() ? new URL(address.trim()).hostname : "");

/** With OUTREACH_URL on its own host, that host serves the links in cold email and sends the main site's pages home. */
function outreachHostRedirects() {
  const { OUTREACH_URL = "", SITE_URL } = process.env;
  const host = hostnameOf(withScheme(OUTREACH_URL.trim()));
  if (!host || !SITE_URL || host === hostnameOf(SITE_URL)) return [];
  const site = new URL(SITE_URL.trim()).origin;
  return MAIN_SITE_PATHS.map((source) => ({ source, has: [{ type: "host" as const, value: host }], destination: `${site}${source}`, permanent: false }));
}

/**
 * Defect's PostHog project. This token is public by design: every browser that counts a visit gets it. Only the live
 * site uses it by default, so previews and local runs count nothing unless NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is set.
 */
const LIVE_POSTHOG_TOKEN = "phc_why7rBEKT7eZG3PWhBtDh3DVRDfK4o9dHwKXvusoXHJT";
const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() || (process.env.VERCEL_ENV === "production" ? LIVE_POSTHOG_TOKEN : "");

/** Next's own rule, written out because PostHog's addresses end in a slash and must keep it. */
const WITHOUT_TRAILING_SLASH = { source: "/:path((?!relay/|/).+)/", destination: "/:path", permanent: true };

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: posthogToken, NEXT_PUBLIC_DEPLOYED_COMMIT: process.env.DEPLOYED_COMMIT?.trim() ?? "" },
  skipTrailingSlashRedirect: true,
  // PGlite loads its own WebAssembly and data files at runtime, so it stays out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // An admin link fetches its page when a pointer gets to it. The browser shows that copy for this long, then asks again.
  experimental: { staleTimes: { static: 30 } },
  async redirects() {
    return [WITHOUT_TRAILING_SLASH, ...outreachHostRedirects()];
  },
  async headers() {
    return [{ source: "/:path*", headers: PAGE_HEADERS }, ...["/paint/:file*", "/team/:file*"].map((source) => ({ source, headers: IMAGE_HEADERS }))];
  },
};

export default nextConfig;
