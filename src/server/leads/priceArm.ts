import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { REGULAR_MONTHLY_PRICE } from "@/lib/emailTemplate";
import { PRICE_ARMS, type PriceArm } from "@/lib/stages";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { notTest } from "./testMark";

export type ArmCounts = [number, number];

/** The price test alternates within each niche: the arm with fewer leads so far, $59 on a tie. */
export function armWithFewer(counts: ArmCounts): PriceArm {
  return counts[0] <= counts[1] ? PRICE_ARMS[0] : PRICE_ARMS[1];
}

async function armCountsIn(niche: string): Promise<ArmCounts> {
  const rows = await (await db())
    .select({ arm: businesses.priceArm, count: sql<number>`count(*)::int` })
    .from(businesses)
    .where(and(eq(businesses.niche, niche), isNotNull(businesses.priceArm), notTest))
    .groupBy(businesses.priceArm);
  const countOf = (arm: PriceArm) => rows.find((row) => row.arm === arm)?.count ?? 0;
  return [countOf(PRICE_ARMS[0]), countOf(PRICE_ARMS[1])];
}

export type PricedLead = Business & { priceArm: number };

const isPriced = (lead: Business): lead is PricedLead => lead.priceArm !== null;

/**
 * The lead's price arm, assigned once by the niche's alternation if it has none yet. The build's banner, the welcome
 * page and checkout all read this one value, so it is set before the first build and never changes by itself.
 */
export async function ensurePriceArm(lead: Business): Promise<PricedLead> {
  if (isPriced(lead)) return lead;
  const arm = armWithFewer(await armCountsIn(lead.niche));
  const [assigned] = await (await db())
    .update(businesses)
    .set({ priceArm: arm, updatedAt: new Date() })
    .where(and(eq(businesses.id, lead.id), isNull(businesses.priceArm)))
    .returning();
  if (assigned && isPriced(assigned)) {
    await record("price test", "set the price", { businessId: lead.id, detail: `$${arm} a month` });
    return assigned;
  }
  const [current] = await (await db()).select().from(businesses).where(eq(businesses.id, lead.id));
  if (!current || !isPriced(current)) throw new Error(`Couldn't set a price for lead ${lead.id}.`);
  return current;
}

/**
 * The monthly price a lead signs up at: its price arm. Every lead with a preview has one (set before its first build),
 * and checkout sets it the same way if it is missing, so the regular price here is never what a lead is charged.
 */
export function monthlyPriceOf(business: Business) {
  return business.priceArm ?? REGULAR_MONTHLY_PRICE;
}
