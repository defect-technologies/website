import "server-only";
import { and, eq, inArray, ne, or } from "drizzle-orm";
import { readDomain, type DomainChoice } from "@/lib/ownDomain";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { launchDomainOf } from "../integrations/domain";
import { updateBusiness } from "../leads/businesses";
import { activeJobFor, lastLaunch, launchBlocker, requestPreview } from "../runner/jobs";

async function isAnotherClients(lead: Business, domain: string): Promise<boolean> {
  const addresses = [`https://${domain}`, `https://www.${domain}`];
  const [other] = await (await db())
    .select({ id: businesses.id })
    .from(businesses)
    .where(and(ne(businesses.id, lead.id), or(eq(businesses.launchDomain, domain), inArray(businesses.siteUrl, addresses))))
    .limit(1);
  return Boolean(other);
}

/** Before the launch, any job the runner hasn't taken reads the domain when it is taken. After it, any job is in the way. */
async function isBusy(lead: Business): Promise<boolean> {
  const active = await activeJobFor(lead.id);
  if (!active || (active.kind === "preview" && !lead.launchedAt)) return false;
  return Boolean(lead.launchedAt) || active.status !== "queued";
}

/** The version that is live now, which is launched again for the new domain. Empty when we have no record of it. */
async function liveVersion(lead: Business): Promise<string> {
  return (await lastLaunch(lead.id))?.result.approvedPreview ?? "";
}

/**
 * The owner names the domain they want their website on. Before the launch it is only saved. A website that is online
 * already is launched again, so that it answers on the new domain and we know which settings the owner has to add.
 */
export async function chooseDomain(lead: Business, typed: string, by: string): Promise<DomainChoice> {
  const read = readDomain(typed);
  if ("problem" in read) return read.problem;
  const { domain } = read;
  if (launchBlocker(lead)) return "no-plan";
  if (domain === launchDomainOf(lead)) return "saved";
  if (await isAnotherClients(lead, domain)) return "taken";
  if (await isBusy(lead)) return "busy";
  const live = lead.launchedAt ? await liveVersion(lead) : "";
  if (lead.launchedAt && !live) return "by-hand";
  await updateBusiness(lead.id, { launchDomain: domain });
  await record(by, "chose their domain", { businessId: lead.id, detail: domain });
  if (live) await requestPreview({ ...lead, launchDomain: domain, previewUrl: live }, by, `The owner wants their website at ${domain}.`, "launch");
  return "saved";
}
