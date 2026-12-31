import "server-only";
import { nameProblem } from "@/lib/businessName";
import { DEFAULT_RESEARCH, searchKey, type ResearchSettings, type Search } from "@/lib/research";
import { and, desc, isNull } from "drizzle-orm";
import { db } from "./db/client";
import { prospects, settings } from "./db/schema";
import { EMAIL_READY, isGoodLead } from "./goodLeads";
import { addLeadRows } from "./leads/import";
import { isBrokenOrJunkEmail } from "./leads/refreshUnsent";
import type { ProspectInput } from "./prospects";
import { leadsWaitingToBuild } from "./runner/jobs";
import { storedSetting } from "./settings";

const RESEARCH_KEY = "research";

export async function researchSettings(): Promise<ResearchSettings> {
  return { ...DEFAULT_RESEARCH, ...(await storedSetting<ResearchSettings>(RESEARCH_KEY)) };
}

export async function updateResearchSettings(patch: Partial<ResearchSettings>, updatedBy: string): Promise<ResearchSettings> {
  const value = { ...(await researchSettings()), ...patch };
  const now = new Date();
  await (await db())
    .insert(settings)
    .values({ key: RESEARCH_KEY, value, updatedBy, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedBy, updatedAt: now } });
  return value;
}

/** The nightly job reports the searches it ran, so the next night starts with the others. */
export async function markSearched(searches: Search[], now = new Date()): Promise<void> {
  const current = await researchSettings();
  const searched = { ...current.searched, ...Object.fromEntries(searches.map((search) => [searchKey(search), now.toISOString()])) };
  await updateResearchSettings({ searched }, "lead finder");
}

/** A prospect in the lead finder's CSV columns, as the CSV import reads them. */
function leadRow(input: ProspectInput): Record<string, string> {
  return {
    place_id: input.place_id,
    business_name: input.business_name,
    website: input.website,
    email: input.email,
    instagram: input.instagram,
    platform: input.platform,
    copyright_year: input.copyright_year?.toString() ?? "",
    outdated_score: input.outdated_score.toString(),
    outdated_signals: input.signals.join(","),
    problem_summary: input.problem_summary,
    lead_type: input.lead_type,
    niche: input.niche === "manual" ? "" : input.niche,
    area: input.area,
    found_date: new Date().toISOString().slice(0, 10),
  };
}

/**
 * Every admin page reads every lead, and the runner builds a few a day, so a large search leaves most of what it found
 * in the prospect database until there is room.
 */
export const LEADS_WAITING_AT_MOST = 1000;

async function roomForLeads(): Promise<number> {
  if (!(await researchSettings()).enabled) return 0;
  return Math.max(0, LEADS_WAITING_AT_MOST - (await leadsWaitingToBuild()));
}

/**
 * With the nightly search on, the audited businesses that need a redesign and show an email become leads, the most
 * outdated first, and the runner builds them on its own. The lead finder already left out online stores, chains and
 * directories. Those that don't fit under LEADS_WAITING_AT_MOST wait as prospects for topUpLeads.
 */
export async function addLeadsFromProspects(inputs: ProspectInput[]): Promise<number> {
  const ready = inputs.filter(
    (input) =>
      input.lead_type === EMAIL_READY &&
      input.email &&
      !isBrokenOrJunkEmail(input.email) &&
      input.website &&
      input.business_name &&
      !nameProblem(input.business_name, { website: input.website, area: input.area }),
  );
  if (!ready.length) return 0;
  const mostOutdated = ready.sort((a, b) => b.outdated_score - a.outdated_score).slice(0, await roomForLeads());
  if (!mostOutdated.length) return 0;
  return (await addLeadRows(mostOutdated.map(leadRow))).added;
}

function storedLeadRow(prospect: typeof prospects.$inferSelect): Record<string, string> {
  return {
    place_id: prospect.placeId ?? "",
    business_name: prospect.businessName,
    website: prospect.website,
    email: prospect.email,
    instagram: prospect.instagram,
    platform: prospect.platform,
    copyright_year: prospect.copyrightYear?.toString() ?? "",
    outdated_score: prospect.outdatedScore.toString(),
    outdated_signals: prospect.signals.join(","),
    problem_summary: prospect.problemSummary,
    lead_type: prospect.leadType,
    niche: prospect.niche,
    area: prospect.area,
    found_date: prospect.foundAt.toISOString().slice(0, 10),
  };
}

/** Moves the most outdated prospects that need a redesign and show an email into the leads, as far as there is room. */
export async function topUpLeads(): Promise<{ added: number }> {
  const room = await roomForLeads();
  if (!room) return { added: 0 };
  const best = await (await db())
    .select()
    .from(prospects)
    .where(and(isGoodLead, isNull(prospects.businessId)))
    .orderBy(desc(prospects.outdatedScore))
    .limit(room);
  if (!best.length) return { added: 0 };
  return { added: (await addLeadRows(best.map(storedLeadRow))).added };
}
