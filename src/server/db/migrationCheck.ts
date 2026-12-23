export type MigrationJournal = { entries: { tag: string; when: number }[] };

export type QueryRows = (sql: string) => Promise<Record<string, unknown>[]>;

type Environment = Record<string, string | undefined>;

const MIGRATE_COMMAND = "DATABASE_URL=... npm run db:migrate";
const OVERRIDE = "In an emergency, SKIP_MIGRATION_CHECK=1 deploys without this check.";
export const DATABASE_TIMEOUT_MS = 10_000;
/** node-postgres gives its own timeouts no error code, so they are known by their message. */
const TIMEOUT_MESSAGES = new Set(["timeout expired", "Query read timeout"]);

/** The migrator's own rule: it applies every migration made after the newest one the database has recorded. */
export function pendingMigrations(journal: MigrationJournal, lastApplied: number): string[] {
  return journal.entries.filter((entry) => entry.when > lastApplied).map((entry) => entry.tag);
}

/** Zero for a database that no migration has run on. */
export async function lastAppliedMigration(query: QueryRows): Promise<number> {
  const [table] = await query("select to_regclass('drizzle.__drizzle_migrations') as name");
  if (!table?.name) return 0;
  const [newest] = await query("select max(created_at) as applied from drizzle.__drizzle_migrations");
  return Number(newest?.applied ?? 0);
}

export function migrationCheckRequired(environment: Environment, forced: boolean): boolean {
  if (environment.SKIP_MIGRATION_CHECK === "1") return false;
  return forced || environment.VERCEL_ENV === "production";
}

/** Safe for a public log: an error message can hold the database's address, so it is never repeated. */
function failureReason(error: unknown): string {
  const { code, message } = error as { code?: string; message?: string };
  if (code) return code;
  if (TIMEOUT_MESSAGES.has(message ?? "")) return `the database did not answer in ${DATABASE_TIMEOUT_MS / 1000} seconds`;
  return "no error code";
}

/** Why this build must stop, or null when the database has every migration. The message never holds the address. */
export async function migrationProblem(journal: MigrationJournal, readLastApplied: () => Promise<number>): Promise<string | null> {
  try {
    const pending = pendingMigrations(journal, await readLastApplied());
    if (pending.length === 0) return null;
    return `The database is missing migrations. Run ${MIGRATE_COMMAND}, then deploy again: ${pending.join(", ")}. ${OVERRIDE}`;
  } catch (error) {
    return `The database's migrations could not be read (${failureReason(error)}). Check DATABASE_URL, then deploy again. ${OVERRIDE}`;
  }
}
