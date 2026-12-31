import "server-only";
import { db } from "../db/client";
import { businesses, type Business, type PreviewJob } from "../db/schema";
import { record } from "../activity";
import { websiteKey } from "@/lib/ownedDomain";
import { domainOf } from "../mail/mime";
import { requestPreview } from "../runner/jobs";
import { newLinkCode, uniqueSlug } from "./import";
import { updateBusiness } from "./businesses";
import { isReachable } from "./reachable";
import { isTest } from "@/lib/testBusiness";
import { ensurePriceArm } from "./priceArm";

export interface QueueSiteInput {
  website: string;
  /** Where to write to the business. Without one, the build waits until someone adds it. */
  email?: string;
  businessName?: string;
  note?: string;
  requestedBy: string;
}

export interface QueueSiteResult {
  lead: Business;
  job: PreviewJob;
  createdLead: boolean;
  createdJob: boolean;
  /** We have no address for the business, so no runner takes the job yet. */
  waitsForAddress: boolean;
}

/** "nikkeinexus.org" → "Nikkeinexus": a placeholder name until the builder reads the real one off the site. */
function nameFromDomain(domain: string): string {
  const base = domain.replace(/^www\./, "").split(".")[0] ?? domain;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/**
 * Queues a business's preview build by its website: the lead with that website (see websiteKey), or a new one. The business
 * never asked us, so a new lead is "queued" and gets the cold email, priced by the niche's alternation like any other.
 */
export async function queueSite(input: QueueSiteInput): Promise<QueueSiteResult> {
  const database = await db();
  const domain = domainOf(input.website);
  const rows = await database.select().from(businesses);
  const key = websiteKey(input.website);
  let lead = rows.find((row) => key && !isTest(row) && websiteKey(row.website) === key) ?? null;
  const createdLead = !lead;
  if (!lead) {
    const businessName = input.businessName?.trim() || nameFromDomain(domain);
    [lead] = await database
      .insert(businesses)
      .values({
        slug: uniqueSlug(businessName, new Set(rows.map((row) => row.slug))),
        linkCode: newLinkCode(),
        businessName,
        website: input.website,
        email: input.email ?? "",
        source: "queued",
        foundDate: new Date().toISOString().slice(0, 10),
        note: `Queued by ${input.requestedBy}.`,
      })
      .returning();
    await record(input.requestedBy, "added a lead", { businessId: lead.id, detail: input.website });
  }
  if (input.email && !lead.email) {
    await updateBusiness(lead.id, { email: input.email });
    await record(input.requestedBy, "added an email address", { businessId: lead.id, detail: input.email });
    lead = { ...lead, email: input.email };
  }
  lead = await ensurePriceArm(lead);
  const { job, created } = await requestPreview(lead, input.requestedBy, input.note ?? "");
  return { lead, job, createdLead, createdJob: created, waitsForAddress: !isReachable(lead) };
}
