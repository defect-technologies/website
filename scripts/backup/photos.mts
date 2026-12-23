/**
 * Saves every client site photo the client database points at. The nightly backup job runs it.
 *
 *   CLIENT_DB_ADMIN_URL=postgres://... npx tsx scripts/backup/photos.mts <output folder>
 *
 * The photos are public files, so it needs no Blob token. It prints counts only.
 */
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { sslFor } from "../../src/server/db/supabaseCa";

/** Only the shared store's /sites/ files, so text in a document can't make the job fetch any other address. */
const PHOTO_URL = /https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/sites\/[^"'\\?\s)]+/g;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const TEXT_QUERIES = [
  "select concat_ws(' ', draft::text, published::text) as text from site_documents",
  "select document::text as text from site_versions",
  "select concat_ws(' ', base::text, proposed::text) as text from site_proposals",
];

export function photoUrls(texts: string[]): string[] {
  return [...new Set(texts.flatMap((text) => text.match(PHOTO_URL) ?? []))];
}

/** Where the photo is saved, or null when its path would leave the output folder's sites/. */
export function photoPath(out: string, url: string): string | null {
  try {
    const target = resolve(out, `.${decodeURIComponent(url.slice(new URL(url).origin.length))}`);
    return target.startsWith(resolve(out, "sites") + sep) ? target : null;
  } catch {
    return null;
  }
}

export type Tally = { saved: number; kept: number; gone: number; rejected: number; failed: number };

const exists = (path: string) => stat(path).then(() => true, () => false);

/** Written under another name first, so a download cut off halfway is fetched again next time. */
async function save(target: string, response: Response) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(`${target}.part`, Buffer.from(await response.arrayBuffer()));
  await rename(`${target}.part`, target);
}

async function savePhoto(out: string, url: string, fetchImpl: typeof fetch): Promise<keyof Tally> {
  const target = photoPath(out, url);
  if (!target) return "rejected";
  if (await exists(target)) return "kept";
  try {
    const response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (response.status === 404) return "gone";
    if (!response.ok) return "failed";
    await save(target, response);
    return "saved";
  } catch {
    return "failed";
  }
}

export async function savePhotos(out: string, urls: string[], fetchImpl: typeof fetch = fetch): Promise<Tally> {
  const tally: Tally = { saved: 0, kept: 0, gone: 0, rejected: 0, failed: 0 };
  for (const url of urls) tally[await savePhoto(out, url, fetchImpl)] += 1;
  return tally;
}

async function documentTexts(url: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: url, ssl: sslFor(url) });
  await client.connect();
  try {
    const texts: string[] = [];
    for (const query of TEXT_QUERIES) texts.push(...(await client.query<{ text: string }>(query)).rows.map((row) => row.text));
    return texts;
  } finally {
    await client.end();
  }
}

async function main() {
  const url = process.env.CLIENT_DB_ADMIN_URL;
  const out = process.argv[2];
  if (!url || !out) throw new Error("Set CLIENT_DB_ADMIN_URL and give the output folder.");
  const tally = await savePhotos(out, photoUrls(await documentTexts(url)));
  console.log(`Photos: ${tally.saved} saved, ${tally.kept} already here, ${tally.gone} gone, ${tally.rejected} rejected, ${tally.failed} failed.`);
  if (tally.failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
