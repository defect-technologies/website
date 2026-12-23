import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { lossSentence } from "@/lib/oldSiteLosses";
import { db } from "../db/client";
import { previewJobs, type Business } from "../db/schema";
import { newestFirst } from "../runner/jobs";

/** The losses in the runner's done report, kept in preview_jobs.result.losses. */
export const OldSiteLossesField = z.array(z.object({ kind: z.string().max(40), name: z.string().max(120) })).max(30);

const Stored = z.object({ losses: OldSiteLossesField });

/** What the build behind the lead's present preview reported, as sentences. Empty when it reported nothing. */
export async function oldSiteLossesFor(lead: Pick<Business, "id" | "previewUrl">): Promise<string[]> {
  if (!lead.previewUrl) return [];
  const [job] = await (await db())
    .select({ result: previewJobs.result })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, lead.id), eq(previewJobs.status, "done"), eq(previewJobs.kind, "preview"), eq(previewJobs.previewUrl, lead.previewUrl)))
    .orderBy(...newestFirst)
    .limit(1);
  const stored = Stored.safeParse(job?.result);
  return stored.success ? [...new Set(stored.data.losses.map(lossSentence))] : [];
}
