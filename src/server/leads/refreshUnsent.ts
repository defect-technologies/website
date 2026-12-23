import "server-only";
import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { websiteKey } from "@/lib/ownedDomain";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import type { ProspectInput } from "../prospects";

/** A lead we found that nobody has emailed, sold to or been asked by, so a newer audit may still correct it. */
const stillUnsent = and(isNull(businesses.firstSentAt), isNull(businesses.paidAt), ne(businesses.source, "request"), ne(businesses.stage, "opted_out"));

const NEVER_EMAILED_TYPES = new Set(["chain", "directory", "store"]);

const RejectedEmails = z.array(z.string()).catch([]);

async function unsentLeads(): Promise<Business[]> {
  return (await db()).select().from(businesses).where(stillUnsent);
}

/** The unsent leads with a website, for the lead finder to audit again. */
export async function unsentLeadSites(): Promise<{ place_id: string; website: string }[]> {
  return (await unsentLeads()).filter((lead) => lead.website).map((lead) => ({ place_id: lead.placeId ?? "", website: lead.website }));
}

/** By place ID when both have one, else by website. */
function isSameBusiness(lead: Business, input: ProspectInput): boolean {
  if (lead.placeId && input.place_id) return lead.placeId === input.place_id;
  const website = websiteKey(input.website);
  return website !== "" && websiteKey(lead.website) === website;
}

/** The audit's address replaces one it saw on the site or rejected. An address a person typed is kept. */
function correctedEmail(lead: Business, input: ProspectInput): string {
  if (NEVER_EMAILED_TYPES.has(input.lead_type)) return "";
  const seen = [...input.emails, ...RejectedEmails.parse(input.audit.rejected_emails)].map((email) => email.toLowerCase());
  return !lead.email || seen.includes(lead.email.toLowerCase()) ? input.email.toLowerCase() : lead.email;
}

/** Whether the site no longer shows something the lead's problem line may have been written about. */
function retractsASignal(lead: Business, input: ProspectInput): boolean {
  return lead.outdatedSignals.split(",").some((signal) => signal.trim() !== "" && !input.signals.includes(signal.trim()));
}

function auditFields(lead: Business, input: ProspectInput): Partial<Business> {
  return {
    problemSummary: input.problem_summary,
    outdatedSignals: input.signals.join(","),
    outdatedScore: input.outdated_score,
    leadType: input.lead_type,
    platform: input.platform,
    copyrightYear: input.copyright_year,
    email: correctedEmail(lead, input),
    ...(retractsASignal(lead, input) ? { emailProblem: "" } : {}),
  };
}

/**
 * Replaces the audit on each unsent lead a reachable site's fresh audit is about, which takes back claims and addresses
 * that were wrong. An unreachable site says nothing, so it changes nothing. Returns how many leads were refreshed.
 */
export async function refreshUnsentLeads(inputs: ProspectInput[]): Promise<number> {
  const audited = inputs.filter((input) => input.reachable);
  if (audited.length === 0) return 0;
  const database = await db();
  let refreshed = 0;
  for (const lead of await unsentLeads()) {
    const input = audited.findLast((candidate) => isSameBusiness(lead, candidate));
    if (!input) continue;
    const updated = await database
      .update(businesses)
      .set({ ...auditFields(lead, input), updatedAt: new Date() })
      .where(and(eq(businesses.id, lead.id), stillUnsent))
      .returning({ id: businesses.id });
    refreshed += updated.length;
  }
  return refreshed;
}
