/**
 * Stops a production build when the database in DATABASE_URL lacks a migration that the code has. It applies nothing.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/check-migrations.mts --force
 */
import { readFile } from "node:fs/promises";
import pg from "pg";
import { DATABASE_TIMEOUT_MS, lastAppliedMigration, migrationCheckRequired, migrationProblem, type MigrationJournal } from "../src/server/db/migrationCheck";
import { sslFor } from "../src/server/db/supabaseCa";

async function readLastApplied(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) throw Object.assign(new Error("DATABASE_URL is not set."), { code: "DATABASE_URL is not set" });
  const client = new pg.Client({ connectionString: url, ssl: sslFor(url), connectionTimeoutMillis: DATABASE_TIMEOUT_MS, query_timeout: DATABASE_TIMEOUT_MS });
  await client.connect();
  try {
    return await lastAppliedMigration(async (sql) => (await client.query(sql)).rows);
  } finally {
    await client.end();
  }
}

if (migrationCheckRequired(process.env, process.argv.includes("--force"))) {
  const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8")) as MigrationJournal;
  const problem = await migrationProblem(journal, readLastApplied);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  console.log("The database has every migration.");
}
