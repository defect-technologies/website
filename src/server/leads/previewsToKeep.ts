import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../db/client";
import { businesses, previewJobs } from "../db/schema";

/**
 * The preview addresses the daily cleanup (engine/ops/cleanup_previews.py) must never delete: every lead's current
 * preview, and each lead's newest built one, which can wait for a founder before it becomes the lead's link
 * (holdForOwner in server/runner/api.ts). Everything else in the previews project belongs to nobody.
 */
export async function previewsToKeep(): Promise<string[]> {
  const database = await db();
  const [current, newest] = await Promise.all([
    database.select({ previewUrl: businesses.previewUrl }).from(businesses).where(ne(businesses.previewUrl, "")),
    database
      .selectDistinctOn([previewJobs.businessId], { previewUrl: previewJobs.previewUrl })
      .from(previewJobs)
      .where(and(eq(previewJobs.status, "done"), ne(previewJobs.previewUrl, "")))
      .orderBy(previewJobs.businessId, sql`${previewJobs.finishedAt} desc nulls last`),
  ]);
  return [...new Set([...current, ...newest].map((row) => row.previewUrl))];
}
