import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "./db/client";
import { portalFailedSignIns } from "./db/schema";

export type Cap = { bucket: string; limit: number; minutes: number };
export type Slots = { ok: true; release(): Promise<void> } | { ok: false; refused: Cap };

/** Each row of portal_failed_sign_ins is one use of a bucket: the email column holds the bucket's name, which is not always an email. */
export async function slotsUsed({ bucket, minutes }: Cap): Promise<number> {
  const since = new Date(Date.now() - minutes * 60 * 1000);
  const [row] = await (await db())
    .select({ count: sql<number>`count(*)::int` })
    .from(portalFailedSignIns)
    .where(and(eq(portalFailedSignIns.email, bucket), gte(portalFailedSignIns.at, since)));
  return row?.count ?? 0;
}

async function giveBack(ids: string[]) {
  if (ids.length > 0) await (await db()).delete(portalFailedSignIns).where(inArray(portalFailedSignIns.id, ids));
}

/**
 * Writes the row before counting. A request that passes has its row saved before it counts, so instances that run at
 * the same moment can refuse one request too many, but can never let one too many through.
 */
async function insertThenCount(caps: Cap[]): Promise<Slots> {
  const taken: string[] = [];
  for (const cap of caps) {
    const [row] = await (await db()).insert(portalFailedSignIns).values({ email: cap.bucket }).returning({ id: portalFailedSignIns.id });
    taken.push(row.id);
    if ((await slotsUsed(cap)) > cap.limit) {
      await giveBack(taken);
      return { ok: false, refused: cap };
    }
  }
  return { ok: true, release: () => giveBack(taken) };
}

let earlierTurns: Promise<unknown> = Promise.resolve();

/** Requests that reach one instance together take turns, so a burst fills a cap instead of refusing all of itself. */
export function takeSlots(caps: Cap[]): Promise<Slots> {
  const turn = earlierTurns.then(() => insertThenCount(caps));
  earlierTurns = turn.catch(() => undefined);
  return turn;
}
