/**
 * Stops the backup job when a restored database has lost most of a table. The nightly job runs it on its scratch restore.
 *
 *   ADMIN_URL=postgres://... CLIENT_URL=postgres://... npx tsx scripts/backup/counts.mts counts.json [--accept]
 *
 * counts.json holds the last good counts. --accept takes a smaller count as the new truth. It prints table names only.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { sslFor } from "../../src/server/db/supabaseCa";

const WATCHED = {
  ADMIN_URL: ["businesses", "messages", "do_not_contact", "client_sites", "expenses"],
  CLIENT_URL: ["site_documents", "site_versions"],
};
/** A table this small can halve in ordinary work. */
const SMALL_TABLE = 10;

export type Counts = Record<string, number>;

const lost = (before: number, now: number) => (before > 0 && now === 0) || (before >= SMALL_TABLE && now < before / 2);

/** The tables that were emptied or more than halved since the last good run. */
export function shrunk(previous: Counts, current: Counts): string[] {
  return Object.entries(previous)
    .filter(([table, before]) => lost(before, current[table] ?? 0))
    .map(([table]) => table);
}

async function lastCounts(path: string): Promise<Counts> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as Counts;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

/** Saves the new counts and returns nothing to report, or keeps the old file and returns the tables that shrank. */
export async function recordCounts(path: string, current: Counts, accept = false): Promise<string[]> {
  const failed = accept ? [] : shrunk(await lastCounts(path), current);
  if (!failed.length) await writeFile(path, `${JSON.stringify(current, null, 2)}\n`);
  return failed;
}

async function countsIn(url: string, tables: string[]): Promise<Counts> {
  const client = new pg.Client({ connectionString: url, ssl: sslFor(url) });
  await client.connect();
  try {
    const counts: Counts = {};
    for (const table of tables) counts[table] = (await client.query<{ count: number }>(`select count(*)::int as count from ${table}`)).rows[0].count;
    return counts;
  } finally {
    await client.end();
  }
}

async function main() {
  const [path, flag] = process.argv.slice(2);
  if (!path) throw new Error("Give the path of counts.json.");
  const current: Counts = {};
  for (const [name, tables] of Object.entries(WATCHED)) {
    const url = process.env[name];
    if (!url) throw new Error(`Set ${name}.`);
    Object.assign(current, await countsIn(url, tables));
  }
  const failed = await recordCounts(path, current, flag === "--accept");
  if (!failed.length) return;
  console.error(`These tables were emptied or more than halved: ${failed.join(", ")}. Run again with --accept if that is right.`);
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
