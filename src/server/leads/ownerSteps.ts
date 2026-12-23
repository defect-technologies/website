import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { OWNER_STEPS, type OwnerStep } from "@/lib/ownerSteps";
import { record } from "../activity";
import { isOurOwnVisit } from "../auth/insider";
import { db } from "../db/client";
import { activity, type Business } from "../db/schema";
import { PACIFIC_MIDNIGHT } from "../outreach/pacificDay";

async function recordedToday(businessId: string, action: string): Promise<boolean> {
  const [row] = await (await db())
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.businessId, businessId), eq(activity.action, action), gte(activity.at, PACIFIC_MIDNIGHT)))
    .limit(1);
  return Boolean(row);
}

/** Notes a step an owner took, once a day, leaving out our own visits. It never fails the page or the payment. */
export async function recordOwnerStep(business: Pick<Business, "id" | "slug">, step: OwnerStep): Promise<void> {
  try {
    if ((await isOurOwnVisit()) || (await recordedToday(business.id, OWNER_STEPS[step]))) return;
    await record("owner", OWNER_STEPS[step], { businessId: business.id });
  } catch (error) {
    console.error("[welcome] owner step not recorded", business.slug, error);
  }
}
