import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "./db/client";
import { settings } from "./db/schema";

/**
 * Takes a named lease in one conditional statement, so a second server instance that asks at the same moment is
 * refused. A holder that stopped without releasing it is taken over after leaseMs.
 */
export async function claimLease(key: string, leaseMs: number): Promise<boolean> {
  const now = Date.now();
  const claimed = await (await db())
    .insert(settings)
    .values({ key, value: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: now, updatedAt: new Date() },
      setWhere: sql`(${settings.value} #>> '{}')::bigint < ${now - leaseMs}`,
    })
    .returning({ key: settings.key });
  return claimed.length > 0;
}

export async function releaseLease(key: string) {
  await (await db()).update(settings).set({ value: 0, updatedAt: new Date() }).where(eq(settings.key, key));
}
