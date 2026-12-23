import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { settings } from "../db/schema";

/** What an alert remembers between runs, so the founders hear of each thing once. */
export async function readAlertState<T>(key: string, fallback: T): Promise<T> {
  const [row] = await (await db()).select().from(settings).where(eq(settings.key, key));
  return (row?.value as T | undefined) ?? fallback;
}

export async function saveAlertState(key: string, value: unknown) {
  await (await db())
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}
