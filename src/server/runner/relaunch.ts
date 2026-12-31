import "server-only";
import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db/client";
import { businesses, clientSites, previewJobs, type Business } from "../db/schema";
import { notTest } from "../leads/testMark";
import { activeJobFor, lastLaunch, launchBlocker, requestPreview } from "./jobs";

export type Skipped = { name: string; why: string };
export type Relaunch = { queued: string[]; skipped: Skipped[] };

const BY_HAND = "Launched by hand, so update it by hand.";
const CLIENT_STAGES: Business["stage"][] = ["paid", "live"];

/** Why a launched site belongs to someone who may no longer want it online, or null for a current client. */
function formerClient({ cancelledAt, stage }: Business): string | null {
  if (cancelledAt) return "They cancelled their plan, so update it by hand.";
  return CLIENT_STAGES.includes(stage) ? null : "They aren't marked as a client, so update it by hand.";
}

async function previewedSince(businessId: string, since: Date): Promise<boolean> {
  const [job] = await (await db())
    .select({ id: previewJobs.id })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.kind, "preview"), gt(sql`coalesce(${previewJobs.finishedAt}, ${previewJobs.createdAt})`, sql`${since.toISOString()}::timestamptz`)))
    .limit(1);
  return Boolean(job);
}

/** The reason this lead's site is left as it is, or the version to launch again: the one that is live now. */
async function relaunchPlan(lead: Business): Promise<{ why: string } | { approvedPreview: string }> {
  const former = formerClient(lead);
  if (former) return { why: former };
  const launch = await lastLaunch(lead.id);
  if (!launch?.finishedAt) return { why: BY_HAND };
  if (await activeJobFor(lead.id)) return { why: "A build or launch is already under way." };
  if (await previewedSince(lead.id, launch.finishedAt)) return { why: "It has changes the owner hasn't published." };
  const blocker = launchBlocker(lead);
  if (blocker) return { why: blocker };
  const { approvedPreview } = launch.result;
  return approvedPreview ? { approvedPreview } : { why: "There is no record of the version the owner approved." };
}

/** Sites added to the admin by hand with no lead behind them. */
async function sitesWithoutLead(): Promise<Skipped[]> {
  const rows = await (await db()).select({ slug: clientSites.slug }).from(clientSites).where(isNull(clientSites.businessId)).orderBy(asc(clientSites.slug));
  return rows.map(({ slug }) => ({ name: slug, why: BY_HAND }));
}

/**
 * Queues a launch of every launched site that is safe to deploy again, on today's kit, and says why each of the others is
 * left alone. A launch ships the version that is live now, never a newer preview.
 */
export async function relaunchLiveSites(by: string): Promise<Relaunch> {
  const launched = await (await db()).select().from(businesses).where(and(isNotNull(businesses.launchedAt), notTest)).orderBy(asc(businesses.businessName));
  const result: Relaunch = { queued: [], skipped: [] };
  for (const lead of launched) {
    const name = lead.businessName || lead.slug;
    const plan = await relaunchPlan(lead);
    if ("why" in plan) {
      result.skipped.push({ name, why: plan.why });
      continue;
    }
    const { created } = await requestPreview({ ...lead, previewUrl: plan.approvedPreview }, by, "", "launch");
    if (created) result.queued.push(name);
    else result.skipped.push({ name, why: "A build or launch is already under way." });
  }
  result.skipped.push(...(await sitesWithoutLead()));
  return result;
}
