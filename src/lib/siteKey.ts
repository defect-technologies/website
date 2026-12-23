import { createHmac } from "node:crypto";

export const SITE_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The key one client site signs and checks its editor tokens with, shared by the server and scripts/editor-site-key.mts. */
export function derivedSiteKey(master: string, slug: string): string {
  return createHmac("sha256", master).update(`editor:${slug}`).digest("base64url");
}
