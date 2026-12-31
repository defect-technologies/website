import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { parse } from "tldts";
import { z } from "zod";
import { nameProblem } from "@/lib/businessName";
import { websiteKey } from "@/lib/ownedDomain";
import { db } from "../db/client";
import { activity, businesses, type Business } from "../db/schema";
import { domainOf } from "../mail/mime";
import type { ProspectInput } from "../prospects";
import { isSharedMailDomain } from "./contactKeys";
import { notTest } from "./testMark";

/** A lead we found that nobody has emailed, sold to or been asked by, so a newer audit may still correct it. */
export const stillUnsent = and(isNull(businesses.firstSentAt), isNull(businesses.paidAt), ne(businesses.source, "request"), notTest, ne(businesses.stage, "opted_out"));

export const NEVER_EMAILED_TYPES = new Set(["chain", "directory", "store"]);

const VALID_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const JUNK_LOCAL = new Set([
  "you", "your", "yourname", "name", "email", "user", "username", "test", "example", "john.doe", "johndoe", "someone",
  "firstname", "mymail", "sample", "filler", "demo", "janedoe", "jane.doe", "noreply", "no-reply", "donotreply",
  "do-not-reply", "mailer-daemon", "postmaster", "abuse", "webmaster", "privacy", "privacypolicy", "dmca", "ccpadr",
  "cpo", "directoryupdate", "legal", "unsubscribe", "accessibility", "ada", "bounce", "mailer",
]);
const JUNK_DOMAIN = new Set([
  "example.com", "example.org", "example.net", "yourcompany.com", "mysite.com", "mystore.com", "yourdomain.com",
  "domain.com", "email.com", "company.com", "yoursite.com", "website.com", "mailservice.com", "doe.com", "info.com",
  "test.com", "keen.io", "latofonts.com", "micahrich.com", "webador.com", "intuit.com", "a8c.in", "consultwick.com",
  "asmobisoft.com", "group.calendar.google.com", "wixpress.com", "sentry.io",
]);
const JUNK_EXACT = new Set(["impallari@gmail.com", "hello@rfuenzalida.com"]);
const GLUED_LOCAL = /^(?:mailt(?:o)?(?=[a-z])|\d{3}[-.\s]\d{4}[a-z]|\d{5}[a-z]|[0-9a-f]{20,}$)|(?:www\.|\.(?:com(?!pany\b)|net|org)[a-z])/i;
const GLUED_PREFIX = /^(?:\d[\d-]*|mailt(?:o)?|n|.*(?:www\.|\.(?:com(?!pany\b)|net|org)))$/i;

/** Whether an address is malformed, a placeholder, a font/platform vendor, or glued text — never a real business inbox. */
export function isBrokenOrJunkEmail(email: string): boolean {
  const lowered = email.trim().toLowerCase();
  if (!lowered) return false;
  if (!VALID_EMAIL.test(lowered) || JUNK_EXACT.has(lowered)) return true;
  const [local, domain] = lowered.split("@");
  return JUNK_LOCAL.has(local) || JUNK_DOMAIN.has(domain) || GLUED_LOCAL.test(local);
}

/** Whether `leadEmail` only glues a stray prefix (such as `\n` -> `n` or a phone number) onto a clean address seen on the page. */
function isGluedPrefixOf(leadEmail: string, seen: string[]): boolean {
  const lowered = leadEmail.trim().toLowerCase();
  if (!lowered.includes("@")) return false;
  const [local, domain] = lowered.split("@");
  return seen.some((candidate) => {
    if (!candidate.includes("@") || candidate === lowered) return false;
    const [cleanLocal, cleanDomain] = candidate.split("@");
    return cleanDomain === domain && cleanLocal.length >= 4 && local.endsWith(cleanLocal) && GLUED_PREFIX.test(local.slice(0, -cleanLocal.length));
  });
}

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

/** What the log says when a person may have set a lead's address. */
const ADDRESS_EDITS = ["edited lead", "added an email address", "added a lead"];

export async function personMaySetAddress(lead: Business): Promise<boolean> {
  if (lead.source !== "lead_finder") return true;
  const edits = await (await db())
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.businessId, lead.id), inArray(activity.action, ADDRESS_EDITS)))
    .limit(1);
  return edits.length > 0;
}

/** Whether an address is at another company: not the website's own domain, and not a provider anyone can sign up to. */
function isAnotherCompanys(email: string, website: string): boolean {
  const domain = domainOf(email);
  return !isSharedMailDomain(domain) && parse(domain).domain !== parse(website).domain;
}

/** The audit's address replaces one it saw on the site or rejected, a broken/junk/glued one, and another company's that an older audit read out of the page's code. An address a person typed is kept. */
async function correctedEmail(lead: Business, input: ProspectInput): Promise<string> {
  if (NEVER_EMAILED_TYPES.has(input.lead_type)) return "";
  const seen = [...input.emails, ...RejectedEmails.parse(input.audit.rejected_emails)].map((email) => email.toLowerCase());
  const audited = input.email.toLowerCase();
  if (!lead.email || seen.includes(lead.email.toLowerCase()) || isGluedPrefixOf(lead.email, seen)) return audited;
  if (!isBrokenOrJunkEmail(lead.email) && !isAnotherCompanys(lead.email, lead.website)) return lead.email;
  return (await personMaySetAddress(lead)) ? lead.email : audited;
}

/** A fresher, valid name from the audit replaces an unconfirmed name (or a broken runner name), never a person-confirmed one. */
function correctedName(lead: Business, input: ProspectInput): Partial<Business> {
  const fresh = input.business_name.trim();
  if (!fresh || fresh === lead.businessName) return {};
  const context = { website: lead.website, slug: lead.slug, area: lead.area };
  if (nameProblem(fresh, context)) return {};
  if (lead.nameConfirmedBy === "") return { businessName: fresh };
  if (lead.nameConfirmedBy === "runner" && nameProblem(lead.businessName, context)) return { businessName: fresh, nameConfirmedBy: "" };
  return {};
}

/** Whether the site no longer shows something the lead's problem line may have been written about. */
function retractsASignal(lead: Business, input: ProspectInput): boolean {
  return lead.outdatedSignals.split(",").some((signal) => signal.trim() !== "" && !input.signals.includes(signal.trim()));
}

async function auditFields(lead: Business, input: ProspectInput): Promise<Partial<Business>> {
  return {
    ...correctedName(lead, input),
    problemSummary: input.problem_summary,
    outdatedSignals: input.signals.join(","),
    outdatedScore: input.outdated_score,
    leadType: input.lead_type,
    platform: input.platform,
    copyrightYear: input.copyright_year,
    email: await correctedEmail(lead, input),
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
      .set({ ...(await auditFields(lead, input)), updatedAt: new Date() })
      .where(and(eq(businesses.id, lead.id), stillUnsent))
      .returning({ id: businesses.id });
    refreshed += updated.length;
  }
  return refreshed;
}
