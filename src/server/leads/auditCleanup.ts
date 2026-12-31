import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, prospects, type Business } from "../db/schema";
import { EMAIL_READY } from "../goodLeads";
import { NEVER_EMAILED_TYPES, personMaySetAddress, stillUnsent } from "./refreshUnsent";

export type AuditLeadRow = {
  businessId: string;
  prospectId: string | null;
  placeId: string;
  businessName: string;
  nameConfirmedBy: string;
  website: string;
  email: string;
  leadType: string;
  area: string;
  stage: string;
  prospectBusinessName: string;
  prospectEmail: string;
  prospectEmails: string[];
  pageTitle: string;
  nameSource: string;
};

export type AuditWaitingRow = {
  prospectId: string;
  placeId: string;
  businessName: string;
  website: string;
  email: string;
  emails: string[];
  leadType: string;
  area: string;
  pageTitle: string;
  nameSource: string;
  outdatedScore: number;
};

/** Unsent leads with their latest prospect audit details, paginated for name/email auditing. */
export async function auditUnsentLeads(offset: number, limit: number): Promise<AuditLeadRow[]> {
  const rows = await (await db()).execute(sql`
    select
      b.id as "businessId",
      p.id as "prospectId",
      coalesce(b.place_id, '') as "placeId",
      b.business_name as "businessName",
      b.name_confirmed_by as "nameConfirmedBy",
      b.website,
      b.email,
      b.lead_type as "leadType",
      b.area,
      b.stage,
      coalesce(p.business_name, '') as "prospectBusinessName",
      coalesce(p.email, '') as "prospectEmail",
      coalesce(p.emails, '[]'::jsonb) as "prospectEmails",
      coalesce(p.page_title, '') as "pageTitle",
      coalesce(p.audit->>'name_source', '') as "nameSource"
    from businesses b
    left join lateral (
      select id, business_name, email, emails, page_title, audit
      from prospects
      where prospects.business_id = b.id
      order by prospects.updated_at desc
      limit 1
    ) p on true
    where b.first_sent_at is null
      and b.paid_at is null
      and b.source <> 'request'
      and b.stage <> 'opted_out'
    order by b.created_at desc, b.id asc
    limit ${limit} offset ${offset}
  `);
  const list = ((rows as unknown as { rows?: AuditLeadRow[] }).rows ?? (rows as unknown as AuditLeadRow[])) as AuditLeadRow[];
  return list.map((row) => ({ ...row, prospectEmails: Array.isArray(row.prospectEmails) ? row.prospectEmails : [] }));
}

/** Waiting email-ready prospects not yet in Pipeline, paginated for name/email auditing. */
export async function auditWaitingProspects(offset: number, limit: number): Promise<AuditWaitingRow[]> {
  const rows = await (await db())
    .select({
      prospectId: prospects.id,
      placeId: prospects.placeId,
      businessName: prospects.businessName,
      website: prospects.website,
      email: prospects.email,
      emails: prospects.emails,
      leadType: prospects.leadType,
      area: prospects.area,
      pageTitle: prospects.pageTitle,
      nameSource: sql<string>`coalesce(${prospects.audit}->>'name_source', '')`,
      outdatedScore: prospects.outdatedScore,
    })
    .from(prospects)
    .where(and(isNull(prospects.businessId), eq(prospects.leadType, EMAIL_READY)))
    .orderBy(desc(prospects.outdatedScore), asc(prospects.id))
    .limit(limit)
    .offset(offset);
  return rows.map((row) => ({ ...row, placeId: row.placeId ?? "" }));
}

export const CleanupEntry = z.object({
  prospectId: z.uuid().optional(),
  businessId: z.uuid().optional(),
  businessName: z.string().trim().max(200).optional(),
  email: z.string().trim().max(320).optional(),
  emails: z.array(z.string().trim().max(320)).max(20).optional(),
  leadType: z.string().trim().max(40).optional(),
  markLost: z.boolean().optional(),
});
export const CleanupBatch = z.object({ updates: z.array(CleanupEntry).min(1).max(500) });
export type CleanupEntry = z.infer<typeof CleanupEntry>;

function resolvedEmail(entry: CleanupEntry): string | undefined {
  if (entry.leadType && NEVER_EMAILED_TYPES.has(entry.leadType)) return "";
  return entry.email !== undefined ? entry.email.toLowerCase() : undefined;
}

function resolvedLeadType(entry: CleanupEntry, nextEmail: string | undefined, currentLeadType: string): string | undefined {
  if (entry.leadType !== undefined) return entry.leadType;
  if (nextEmail === "" && currentLeadType === EMAIL_READY) return "outdated-no-email";
  return undefined;
}

function namePatch(lead: Business, businessName: string | undefined): { patch: Partial<Business>; note: string } {
  const canRename = lead.nameConfirmedBy === "" || lead.nameConfirmedBy === "runner";
  if (!businessName || businessName === lead.businessName || !canRename) return { patch: {}, note: "" };
  return { patch: { businessName, nameConfirmedBy: "" }, note: `name: ${lead.businessName || "(none)"} → ${businessName}` };
}

async function emailPatch(lead: Business, nextEmail: string | undefined): Promise<{ patch: Partial<Business>; note: string }> {
  if (nextEmail === undefined || nextEmail === lead.email.toLowerCase()) return { patch: {}, note: "" };
  if (await personMaySetAddress(lead)) return { patch: {}, note: "" };
  return { patch: { email: nextEmail }, note: `email: ${lead.email || "(none)"} → ${nextEmail || "(none)"}` };
}

function stageAndTypePatch(lead: Business, entry: CleanupEntry, nextEmail: string | undefined): { patch: Partial<Business>; notes: string[] } {
  const patch: Partial<Business> = {};
  const notes: string[] = [];
  const nextType = resolvedLeadType(entry, nextEmail, lead.leadType);
  if (nextType !== undefined && nextType !== lead.leadType) {
    patch.leadType = nextType;
    notes.push(`type: ${lead.leadType || "(none)"} → ${nextType}`);
  }
  if (entry.markLost && lead.stage !== "lost") {
    patch.stage = "lost";
    notes.push(`stage: ${lead.stage} → lost`);
  }
  return { patch, notes };
}

async function applyLeadCleanup(lead: Business, entry: CleanupEntry, nextEmail: string | undefined): Promise<{ changed: boolean; detail: string }> {
  const renamed = namePatch(lead, entry.businessName);
  const remailed = await emailPatch(lead, nextEmail);
  const status = stageAndTypePatch(lead, entry, remailed.patch.email);
  const notes = [renamed.note, remailed.note, ...status.notes].filter(Boolean);
  if (notes.length === 0) return { changed: false, detail: "" };
  const patch: Partial<Business> = { ...renamed.patch, ...remailed.patch, ...status.patch };
  const updated = await (await db())
    .update(businesses)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(businesses.id, lead.id), stillUnsent))
    .returning({ id: businesses.id });
  return { changed: updated.length > 0, detail: notes.join("; ") };
}

function prospectPatch(prospect: typeof prospects.$inferSelect, entry: CleanupEntry, nextEmail: string | undefined): Partial<typeof prospects.$inferInsert> {
  const patch: Partial<typeof prospects.$inferInsert> = {};
  if (entry.businessName !== undefined && entry.businessName !== prospect.businessName) patch.businessName = entry.businessName;
  if (nextEmail !== undefined && nextEmail !== prospect.email.toLowerCase()) patch.email = nextEmail;
  if (entry.emails !== undefined) patch.emails = entry.emails.map((email) => email.toLowerCase());
  const nextType = resolvedLeadType(entry, nextEmail, prospect.leadType);
  if (nextType !== undefined && nextType !== prospect.leadType) patch.leadType = nextType;
  return patch;
}

async function updateProspectRow(prospect: typeof prospects.$inferSelect | undefined, entry: CleanupEntry, nextEmail: string | undefined): Promise<boolean> {
  if (!prospect) return false;
  const patch = prospectPatch(prospect, entry, nextEmail);
  if (Object.keys(patch).length === 0) return false;
  await (await db()).update(prospects).set({ ...patch, updatedAt: new Date() }).where(eq(prospects.id, prospect.id));
  return true;
}

/**
 * Applies name, email and lead-type fixes to prospects and unsent leads without touching Playwright render scores or
 * signals. Person-confirmed names and person-edited emails are never overwritten.
 */
export async function applyContactCleanup(updates: CleanupEntry[]): Promise<{ prospects: number; leads: number }> {
  const database = await db();
  const prospectIds = updates.map((u) => u.prospectId).filter((id): id is string => Boolean(id));
  const businessIds = updates.map((u) => u.businessId).filter((id): id is string => Boolean(id));
  const [prospectRows, leadRows] = await Promise.all([
    prospectIds.length ? database.select().from(prospects).where(inArray(prospects.id, prospectIds)) : [],
    businessIds.length ? database.select().from(businesses).where(and(inArray(businesses.id, businessIds), stillUnsent)) : [],
  ]);
  const prospectMap = new Map(prospectRows.map((row) => [row.id, row]));
  const leadMap = new Map(leadRows.map((row) => [row.id, row]));

  let prospectsUpdated = 0;
  let leadsUpdated = 0;
  for (const entry of updates) {
    const nextEmail = resolvedEmail(entry);
    const prospect = entry.prospectId ? prospectMap.get(entry.prospectId) : undefined;
    if (await updateProspectRow(prospect, entry, nextEmail)) prospectsUpdated += 1;
    const linkedBusinessId = entry.businessId ?? prospect?.businessId ?? undefined;
    if (!linkedBusinessId) continue;
    const lead = leadMap.get(linkedBusinessId) ?? (await database.select().from(businesses).where(and(eq(businesses.id, linkedBusinessId), stillUnsent)))[0];
    if (!lead) continue;
    const result = await applyLeadCleanup(lead, entry, nextEmail);
    if (!result.changed) continue;
    leadsUpdated += 1;
    await record("bot:lead-finder", "cleaned lead contact details", { businessId: lead.id, detail: result.detail });
  }
  return { prospects: prospectsUpdated, leads: leadsUpdated };
}
