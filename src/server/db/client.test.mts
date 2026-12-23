/**
 * A stalled pooler must not hold the single connection of an instance until the platform kills the request.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });

const poolOptions: Record<string, unknown>[] = [];
let transactionModeAnswers = true;
class FakePool {
  constructor(options: Record<string, unknown>) {
    poolOptions.push(options);
  }
  on() {}
  async query() {
    if (!transactionModeAnswers) throw new Error("the pooler refused the connection");
    return { rows: [] };
  }
  async end() {}
}

/** Opens the database for one address, as a new server instance would. */
async function poolsFor(url: string): Promise<Record<string, unknown>[]> {
  poolOptions.length = 0;
  (globalThis as { defectDb?: unknown }).defectDb = undefined;
  process.env.DATABASE_URL = url;
  const { db } = await import("./client");
  await db();
  return [...poolOptions];
}

const SESSION_POOLER = "postgres://postgres.ref:pass@aws-1-us-west-2.pooler.supabase.com:5432/postgres";
mock.module("pg", { namedExports: { Pool: FakePool }, defaultExport: { Pool: FakePool } });
mock.module("drizzle-orm/node-postgres", { namedExports: { drizzle: () => ({ driver: "node-postgres" }) } });

test("the pool gives up on a stalled connection and a stalled query", async () => {
  process.env.DATABASE_URL = "postgres://user:pass@db.example.com:5432/app";
  const { db } = await import("./client");
  await db();
  const [options] = poolOptions;
  assert.equal(options.max, 1);
  for (const name of ["connectionTimeoutMillis", "idleTimeoutMillis", "query_timeout", "statement_timeout"]) {
    assert.equal(typeof options[name], "number", name);
  }
  assert.ok((options.query_timeout as number) >= 30_000, "long enough for the sync cron's slowest query");
});

test("a Supabase pooler address gets several connections in transaction mode", async () => {
  transactionModeAnswers = true;
  const [options, ...others] = await poolsFor(SESSION_POOLER);
  assert.equal(others.length, 0);
  assert.equal(options.max, 5);
  assert.match(options.connectionString as string, /pooler\.supabase\.com:6543\/postgres$/);
  assert.equal(options.statement_timeout, undefined, "a session setting, which transaction mode does not keep");
  assert.equal(typeof options.query_timeout, "number");
});

test("when transaction mode does not answer, the instance uses one session connection as before", async () => {
  transactionModeAnswers = false;
  const [, session] = await poolsFor(SESSION_POOLER);
  assert.equal(session.max, 1);
  assert.equal(session.connectionString, SESSION_POOLER);
  assert.equal(typeof session.statement_timeout, "number");
  transactionModeAnswers = true;
});

test("only a Supabase pooler address has a transaction mode", async () => {
  const { sharedPoolerUrl } = await import("./client");
  assert.equal(sharedPoolerUrl("postgres://user:pass@db.example.com:5432/app"), null);
  assert.equal(sharedPoolerUrl("postgres://postgres:pass@db.abcdefgh.supabase.co:5432/postgres"), null);
  const already = "postgres://postgres.ref:pass@aws-1-us-west-2.pooler.supabase.com:6543/postgres";
  assert.equal(sharedPoolerUrl(already), already);
});

test("a Neon address is reached over node-postgres too, so a restore onto Neon has transactions", async () => {
  const [options] = await poolsFor("postgres://user:pass@ep-test-123.us-west-2.aws.neon.tech/main");
  assert.equal(options?.max, 1);
  const { db } = await import("./client");
  assert.equal(((await db()) as unknown as { driver: string }).driver, "node-postgres");
});
