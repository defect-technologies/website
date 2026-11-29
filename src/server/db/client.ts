import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { env, isDevelopment } from "../env";
import * as schema from "./schema";
import { SUPABASE_CA } from "./supabaseCa";

export type Db = NeonHttpDatabase<typeof schema>;

/** The cron syncs run small upserts; their minutes go to Gmail and Stripe, so a minute is generous for any one query. */
const CONNECT_TIMEOUT_MS = 10_000;
const IDLE_TIMEOUT_MS = 30_000;
const STATEMENT_TIMEOUT_MS = 60_000;

/** Neon's own driver for a Neon address; any other Postgres (Supabase) over postgres.js. */
export function isNeon(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith(".neon.tech");
  } catch {
    return false;
  }
}

function isSupabase(url: string): boolean {
  return /\.supabase\.(com|co)$/.test(new URL(url).hostname);
}

const SESSION_PORT = 5432;
const TRANSACTION_PORT = 6543;
/** How many queries of one instance go at the same time in the pooler's transaction mode. */
const SHARED_CONNECTIONS = 5;

/**
 * Supabase's pooler has two modes on one host. On port 5432 a client holds a database connection for as long as it is
 * open, so an instance may open only one, and every query of a page waits for the one before it. On port 6543 a client
 * holds one only while a query or a transaction runs, so an instance may open several. This gives the second address
 * for the first, or null for a database that has no such pooler.
 */
export function sharedPoolerUrl(url: string): string | null {
  const { hostname, port } = new URL(url);
  if (!hostname.endsWith(".pooler.supabase.com")) return null;
  if (port === String(TRANSACTION_PORT)) return url;
  const shared = url.replace(`@${hostname}:${SESSION_PORT}`, `@${hostname}:${TRANSACTION_PORT}`);
  return shared === url ? null : shared;
}

type PgPool = import("pg").Pool;
type PgPoolClass = typeof import("pg").Pool;

function poolOptions(url: string) {
  return {
    connectionString: url,
    ssl: isSupabase(url) ? { ca: SUPABASE_CA } : undefined,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    query_timeout: STATEMENT_TIMEOUT_MS + 5_000,
  };
}

/** The pooler can drop an idle connection; without a listener that error would crash the function. */
function watched(pool: PgPool): PgPool {
  pool.on("error", (error) => console.error("[db] Idle connection failed", error.message));
  return pool;
}

/**
 * Several connections through the pooler's transaction mode, or null when this database has no such mode or it does
 * not answer. A statement timeout is a setting of one session, which this mode does not keep, so the client's own
 * query timeout is the limit here.
 */
async function sharedPool(Pool: PgPoolClass, url: string): Promise<PgPool | null> {
  const shared = sharedPoolerUrl(url);
  if (!shared) return null;
  const pool = watched(new Pool({ ...poolOptions(shared), max: SHARED_CONNECTIONS }));
  try {
    await pool.query("select 1");
    return pool;
  } catch (error) {
    console.error("[db] The pooler's transaction mode did not answer. This instance uses one session connection.", (error as Error).message);
    await pool.end().catch(() => undefined);
    return null;
  }
}

/** One connection that the instance holds: the pooler shares them out. */
function sessionPool(Pool: PgPoolClass, url: string): PgPool {
  return watched(new Pool({ ...poolOptions(url), max: 1, statement_timeout: STATEMENT_TIMEOUT_MS }));
}

/**
 * The database in DATABASE_URL: Neon over its HTTP driver, or any other Postgres over node-postgres (postgres.js stalls
 * on Supabase's poolers when queries overlap). Moving the admin off Neon is then only a change of
 * DATABASE_URL: Neon bills each minute the database is awake, and the admin, asked all day by the runner and the bots,
 * used up the free month on 28 October. On a laptop with no DATABASE_URL, an in-process Postgres (PGlite) under
 * .data/, migrated on first use. All speak the same Drizzle query API.
 */
async function connect(): Promise<Db> {
  const url = env.databaseUrl();
  if (url && isNeon(url)) return drizzleNeon(neon(url), { schema });
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = (await sharedPool(Pool, url)) ?? sessionPool(Pool, url);
    return drizzle(pool, { schema }) as unknown as Db;
  }
  if (!isDevelopment) throw new Error("DATABASE_URL is not set.");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(".data", { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const local = drizzle(new PGlite(".data/pglite"), { schema });
  await migrate(local, { migrationsFolder: "drizzle" });
  return local as unknown as Db;
}

const globalForDb = globalThis as unknown as { defectDb?: Promise<Db> };

export function db(): Promise<Db> {
  globalForDb.defectDb ??= connect().catch((error) => {
    globalForDb.defectDb = undefined;
    throw error;
  });
  return globalForDb.defectDb;
}
