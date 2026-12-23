export type MigrationJournal = { entries: { tag: string; when: number }[] };

export type QueryRows = (sql: string) => Promise<Record<string, unknown>[]>;

type Environment = Record<string, string | undefined>;

const MIGRATE_COMMAND = "DATABASE_URL=... npm run db:migrate";
const OVERRIDE = "In an emergency, SKIP_MIGRATION_CHECK=1 deploys without this check.";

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

/** Why this build must stop, or null when the database has every migration. The message never holds the address. */
export async function migrationProblem(journal: MigrationJournal, readLastApplied: () => Promise<number>): Promise<string | null> {
  try {
    const pending = pendingMigrations(journal, await readLastApplied());
    if (pending.length === 0) return null;
    return `The database is missing migrations. Run ${MIGRATE_COMMAND}, then deploy again: ${pending.join(", ")}. ${OVERRIDE}`;
  } catch (error) {
    const code = (error as { code?: string }).code ?? "no error code";
    return `The database's migrations could not be read (${code}). Check DATABASE_URL, then deploy again. ${OVERRIDE}`;
  }
}
