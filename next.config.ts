import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its own WebAssembly and data files at runtime, so it stays out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // An admin link fetches its page when a pointer gets to it. The browser shows that copy for this long, then asks again.
  experimental: { staleTimes: { static: 30 } },
};

export default nextConfig;
