/**
 * Prints one client site's editor key, to pipe straight into its Vercel project:
 *   npx tsx scripts/editor-site-key.mts <slug> | npx vercel env add EDITOR_SECRET production --sensitive --force
 */
import { derivedSiteKey, SITE_SLUG } from "../src/lib/siteKey";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const slug = process.argv[2] ?? "";
const master = process.env.EDITOR_MASTER_SECRET?.trim() ?? "";
if (!SITE_SLUG.test(slug)) fail("Usage: tsx scripts/editor-site-key.mts <slug>");
if (!master) fail("Set EDITOR_MASTER_SECRET first.");
if (process.stdout.isTTY) fail("The key is never shown on screen. Pipe this into the command that stores it.");
process.stdout.write(derivedSiteKey(master, slug));
