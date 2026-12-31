import "server-only";
import { CANCELLED_STEP, RUNNER_ACTOR } from "@/lib/previewJobs";
import { isClient } from "@/lib/stages";
import { record } from "../activity";
import type { Business, PreviewJob } from "../db/schema";
import { blockedContacts } from "../leads/businesses";
import { isBlocked } from "../leads/contactKeys";
import { turnedAway } from "../leads/turnedAway";
import { leadForJob, updateJob } from "./jobs";

/** Nothing new is built for a business that opted out or is on the do-not-contact list. A client is still served, also after they cancel. */
const wantsNothing = async (lead: Business) => turnedAway(lead) || (!isClient(lead) && isBlocked(await blockedContacts(), lead));

/**
 * Cancels a preview build a runner just claimed when its business wants nothing from us. It is asked after the claim, so
 * an opt-out that came while the job was claimed counts too. One that comes later is caught when the build ends (api.ts).
 */
export async function refusedToBuild(job: PreviewJob): Promise<boolean> {
  if (job.kind !== "preview") return false;
  const lead = await leadForJob(job);
  if (!(await wantsNothing(lead))) return false;
  await updateJob(job.id, { status: "failed", step: CANCELLED_STEP, finishedAt: new Date() });
  await record(RUNNER_ACTOR, "cancelled a build: they opted out", { businessId: lead.id });
  return true;
}
