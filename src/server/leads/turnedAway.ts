import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { CANCELLED_STEP } from "@/lib/previewJobs";
import { db } from "../db/client";
import { previewJobs, type Business } from "../db/schema";

/**
 * A business that opted out and never paid: nothing more is built or shown for it. A client who was read as an opt-out
 * after paying is still served.
 */
export const turnedAway = (lead: Pick<Business, "stage" | "paidAt">) => lead.stage === "opted_out" && !lead.paidAt;

/** turnedAway, for a query over businesses. The names are written out so they keep their table inside any query. */
export const isTurnedAway = sql`(businesses.stage = 'opted_out' and businesses.paid_at is null)`;

/** turnedAway, for a query over preview jobs. */
export const jobOfTurnedAway = sql`exists (select 1 from businesses where businesses.id = preview_jobs.business_id and ${isTurnedAway})`;

const cancelled = () => ({ status: "failed" as const, step: CANCELLED_STEP, finishedAt: new Date() });

/** Cancels a build that a runner took but has not started, when its business opted out in between. Says whether it did. */
export async function cancelUnstartedBuild(jobId: string): Promise<boolean> {
  const rows = await (await db())
    .update(previewJobs)
    .set(cancelled())
    .where(and(eq(previewJobs.id, jobId), eq(previewJobs.status, "claimed"), jobOfTurnedAway))
    .returning({ id: previewJobs.id });
  return rows.length > 0;
}

/** Cancels the queued builds of turned-away businesses: one business, or all of them. */
export async function cancelQueuedBuilds(businessId?: string) {
  await cancelQueuedJobs(and(jobOfTurnedAway, businessId ? eq(previewJobs.businessId, businessId) : undefined));
}

/** A test that is closed counts as lost, not as opted out, so cancelQueuedBuilds passes it by. */
export async function cancelQueuedBuildsOfTest(businessId: string) {
  await cancelQueuedJobs(eq(previewJobs.businessId, businessId));
}

async function cancelQueuedJobs(whose: SQL | undefined) {
  await (await db())
    .update(previewJobs)
    .set(cancelled())
    .where(and(eq(previewJobs.status, "queued"), whose));
}
