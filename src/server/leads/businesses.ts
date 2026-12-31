import "server-only";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { OWNER_STEPS, type OwnerStep } from "@/lib/ownerSteps";
import { stagesBefore } from "@/lib/stages";
import { isTest } from "@/lib/testBusiness";
import { db } from "../db/client";
import { businesses, doNotContact, type Business, type Stage } from "../db/schema";
import { contactKeys, isSharedDomainKey, type Contact } from "./contactKeys";
import { notTest } from "./testMark";
import { cancelQueuedBuilds, cancelQueuedBuildsOfTest } from "./turnedAway";

export async function businessById(id: string): Promise<Business | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await (await db()).select().from(businesses).where(eq(businesses.id, id));
  return row ?? null;
}

/** The lead behind a preview or welcome link. Codes are random, so a miss is just a wrong link. */
export async function businessByLinkCode(code: string): Promise<Business | null> {
  if (!/^[a-z0-9]{4,32}$/i.test(code)) return null;
  const [row] = await (await db()).select().from(businesses).where(eq(businesses.linkCode, code));
  return row ?? null;
}

/** The stages a test business can have. It is never emailed and never pays, so it reaches no other. */
const TEST_STAGES: Stage[] = ["new", "preview_built", "lost"];

/** Moves a lead forward to `stage`, and never backward: a late click can't undo a reply. */
export async function advanceStage(id: string, stage: Stage) {
  const earlier = stagesBefore(stage);
  if (earlier.length === 0) return;
  await (await db())
    .update(businesses)
    .set({ stage, updatedAt: new Date() })
    .where(and(eq(businesses.id, id), inArray(businesses.stage, earlier), TEST_STAGES.includes(stage) ? undefined : notTest));
}

/** What would make a test business somebody we can write to, or a client. */
const REAL_ONLY = ["email", "ownerEmail", "paidAt", "stripeCustomerId", "stripeSubscriptionId", "firstSentAt", "followUpSentAt"] as const;

const isRealOnly = (fields: Partial<Business>) => REAL_ONLY.some((field) => fields[field]) || (fields.stage !== undefined && !TEST_STAGES.includes(fields.stage));

/**
 * Changes a business, but never its source, so nothing here can make a test real or a real business a test. A test never
 * gets an address, a payment or a client's stage.
 */
export async function updateBusiness(id: string, fields: Partial<Omit<Business, "source">>) {
  if ("source" in fields) throw new Error("updateBusiness can't change the source of a business.");
  await (await db())
    .update(businesses)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(eq(businesses.id, id), isRealOnly(fields) ? notTest : undefined));
}

/**
 * Everything an opt-out blocks, checked with `isBlocked`. Opted-out leads count even if their keys never reached the table,
 * and a bare shared domain saved by an older opt-out is ignored, so one Gmail opt-out doesn't block every Gmail user.
 */
export async function blockedContacts(): Promise<Set<string>> {
  const database = await db();
  const [saved, optedOut] = await Promise.all([
    database.select({ key: doNotContact.domain }).from(doNotContact),
    database.select({ email: businesses.email, website: businesses.website, placeId: businesses.placeId }).from(businesses).where(and(eq(businesses.stage, "opted_out"), notTest)),
  ]);
  const keys = saved.map((row) => row.key).filter((key) => !isSharedDomainKey(key));
  return new Set([...keys, ...optedOut.flatMap(contactKeys)]);
}

export type OptOutTarget = Pick<Business, "id" | "email" | "website" | "placeId" | "source">;

/**
 * Opt-outs are permanent: the business, by its email (its domain unless that's a shared provider), its website and its
 * Google place, plus any other address they wrote from. A test business is only closed: its website may be a real one,
 * whose owner asked for nothing.
 */
export async function optOut(business: OptOutTarget, reason: string, alsoFrom: Contact[] = []) {
  if (isTest(business)) {
    await updateBusiness(business.id, { stage: "lost" });
    await cancelQueuedBuildsOfTest(business.id);
    return;
  }
  const keys = new Set([business, ...alsoFrom].flatMap(contactKeys));
  const rows = [...keys].map((domain) => ({ domain, reason }));
  if (rows.length > 0) await (await db()).insert(doNotContact).values(rows).onConflictDoNothing();
  await updateBusiness(business.id, { stage: "opted_out" });
  await cancelQueuedBuilds(business.id);
}

export type LeadFilter = { stage?: Stage | "all"; niche?: string; arm?: number | null };

export async function listBusinesses({ stage = "all", niche = "", arm = null }: LeadFilter = {}) {
  const conditions = [
    stage === "all" ? undefined : eq(businesses.stage, stage),
    niche ? eq(businesses.niche, niche) : undefined,
    arm ? eq(businesses.priceArm, arm) : undefined,
  ].filter(Boolean);
  return (await db())
    .select()
    .from(businesses)
    .where(and(...conditions))
    .orderBy(desc(businesses.outdatedScore), businesses.businessName)
    .limit(500);
}

export async function stageCounts(): Promise<Record<string, number>> {
  const rows = await (await db())
    .select({ stage: businesses.stage, count: sql<number>`count(*)::int` })
    .from(businesses)
    .where(notTest)
    .groupBy(businesses.stage);
  return Object.fromEntries(rows.map((row) => [row.stage, row.count]));
}

export type ArmFunnel = { arm: number; leads: number; sent: number; clicked: number; replied: number; welcomed: number; triedToPay: number; paid: number };

/** How far each price arm's leads got, counting a lead at every step it has reached. */
export async function funnelByArm(): Promise<ArmFunnel[]> {
  const reached = (column: unknown) => sql<number>`count(*) filter (where ${column} is not null)::int`;
  // Spelled out because Drizzle drops table names inside a selected field, and "id" would then mean the activity's own.
  const took = (step: OwnerStep) =>
    sql<number>`count(*) filter (where exists (select 1 from activity where activity.business_id = businesses.id and activity.action = ${OWNER_STEPS[step]}))::int`;
  const rows = await (await db())
    .select({
      arm: businesses.priceArm,
      leads: sql<number>`count(*)::int`,
      sent: reached(businesses.firstSentAt),
      clicked: reached(businesses.clickedAt),
      replied: reached(businesses.repliedAt),
      welcomed: took("welcomed"),
      triedToPay: took("triedToPay"),
      paid: reached(businesses.paidAt),
    })
    .from(businesses)
    .where(and(isNotNull(businesses.priceArm), notTest))
    .groupBy(businesses.priceArm);
  return rows.map((row) => ({ ...row, arm: Number(row.arm) })).sort((a, b) => a.arm - b.arm);
}
