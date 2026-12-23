import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { lastAppliedMigration, migrationCheckRequired, migrationProblem, pendingMigrations, type MigrationJournal } from "./migrationCheck";
import { sslFor, SUPABASE_CA } from "./supabaseCa";

const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as MigrationJournal;
const allTags = journal.entries.map((entry) => entry.tag);
const newestTag = allTags.at(-1)!;

function reader(database: PGlite) {
  return () => lastAppliedMigration(async (sql) => (await database.query<Record<string, unknown>>(sql)).rows);
}

test("a database with every migration passes, and one behind names the missing tag", async () => {
  const database = new PGlite();
  await migrate(drizzle(database), { migrationsFolder: "drizzle" });
  assert.equal(await migrationProblem(journal, reader(database)), null);

  await database.query("delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations)");
  assert.deepEqual(pendingMigrations(journal, await reader(database)()), [newestTag]);
  assert.match((await migrationProblem(journal, reader(database)))!, new RegExp(`npm run db:migrate, then deploy again: ${newestTag}\\.`));
  await database.close();
});

test("an empty database is missing every migration", async () => {
  const database = new PGlite();
  assert.deepEqual(pendingMigrations(journal, await reader(database)()), allTags);
  await database.close();
});

test("a failed query stops the build without repeating the error text", async () => {
  const problem = await migrationProblem(journal, async () => {
    throw Object.assign(new Error("getaddrinfo ENOTFOUND db.private.example"), { code: "ENOTFOUND" });
  });
  assert.match(problem!, /could not be read \(ENOTFOUND\)/);
  assert.doesNotMatch(problem!, /private/);
});

test("a failure with no error code says whether the database timed out, without the error text", async () => {
  const problemFor = async (message: string) =>
    (await migrationProblem(journal, async () => {
      throw new Error(message);
    }))!;
  for (const timeout of ["timeout expired", "Query read timeout"]) {
    assert.match(await problemFor(timeout), /could not be read \(the database did not answer in 10 seconds\)/);
  }
  const other = await problemFor("Connection to db.private.example terminated unexpectedly");
  assert.match(other, /could not be read \(no error code\)/);
  assert.doesNotMatch(other, /private/);
});

test("only a production build or --force checks, unless the override is set", () => {
  assert.equal(migrationCheckRequired({ VERCEL_ENV: "production" }, false), true);
  assert.equal(migrationCheckRequired({ VERCEL_ENV: "preview" }, false), false);
  assert.equal(migrationCheckRequired({}, false), false);
  assert.equal(migrationCheckRequired({}, true), true);
  assert.equal(migrationCheckRequired({ VERCEL_ENV: "production", SKIP_MIGRATION_CHECK: "1" }, false), false);
});

test("the build script exits 1 for a database that does not answer and never prints its address", async () => {
  assert.match(JSON.parse(readFileSync("package.json", "utf8")).scripts.build, /check-migrations\.mts && next build/);
  const run = promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/check-migrations.mts"], {
    env: { ...process.env, VERCEL_ENV: "production", SKIP_MIGRATION_CHECK: "", DATABASE_URL: "postgres://someone:hidden-word@127.0.0.1:1/none" },
  });
  await assert.rejects(run, (error: { code: number; stderr: string; stdout: string }) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /could not be read \(ECONNREFUSED\)/);
    assert.doesNotMatch(error.stderr + error.stdout, /hidden-word|someone|127\.0\.0\.1/);
    return true;
  });
});

test("only Supabase addresses get the Supabase certificate authority", () => {
  assert.deepEqual(sslFor("postgres://u:p@aws-0-us-west-1.pooler.supabase.com:6543/postgres"), { ca: SUPABASE_CA });
  assert.deepEqual(sslFor("postgres://u:p@db.abc.supabase.co:5432/postgres"), { ca: SUPABASE_CA });
  assert.equal(sslFor("postgres://u:p@ep-x.us-east-2.aws.neon.tech/db?sslmode=require"), undefined);
  assert.equal(sslFor("postgres://u:p@localhost:5432/db"), undefined);
});
