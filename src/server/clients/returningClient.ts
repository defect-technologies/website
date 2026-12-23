import "server-only";
import { and, eq } from "drizzle-orm";
import { record } from "../activity";
import { flagPaidStepFailed, flagReturn, takedownHeadline } from "../alerts/money";
import { closeFlagsOn } from "../bots/flags";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { sendWelcome } from "../onboarding/welcome";
import { changeSiteOwner, clientSite, openPortal } from "../sites/clientSites";
import { normalizeEmail } from "../sites/siteEditors";

export type NewPlan = { subscriptionId: string; customerId: string; label: string; startedAt: Date };

/** Only one of the requests that see the new plan wins: the record must still hold the plan it replaces. */
async function takeNewPlan(client: Business, plan: NewPlan, ownerEmail: string): Promise<Business | null> {
  if (!client.stripeSubscriptionId) return null;
  const setAside = client.stage === "lost" || client.stage === "opted_out";
  const [claimed] = await (await db())
    .update(businesses)
    .set({
      stripeSubscriptionId: plan.subscriptionId,
      stripeCustomerId: plan.customerId,
      plan: plan.label,
      cancelledAt: null,
      planEndsAt: null,
      ...(ownerEmail && { ownerEmail }),
      ...(setAside && { stage: client.launchedAt ? ("live" as const) : ("paid" as const) }),
      updatedAt: new Date(),
    })
    .where(and(eq(businesses.id, client.id), eq(businesses.stripeSubscriptionId, client.stripeSubscriptionId)))
    .returning();
  return claimed ?? null;
}

/** The payer signs in with the address they paid with, as after a first payment. Returns the owner it replaced, if it did. */
async function reopenPortal(client: Business, payerEmail: string): Promise<string> {
  const site = await clientSite(client.slug);
  if (!site) {
    await openPortal(client, client.ownerEmail || client.email, "stripe sync");
    return "";
  }
  if (!payerEmail || site.ownerEmail === normalizeEmail(payerEmail)) return "";
  await changeSiteOwner(client.slug, payerEmail);
  return site.ownerEmail;
}

/**
 * A client whose plan ended has a new one, from the welcome page or made by hand in Stripe. `paidAt` stays the first
 * payment's date, which the Terms' twelve months count from. `ownerEmail` is empty when no checkout named one.
 * False when another request has already recorded it.
 */
export async function welcomeBack(client: Business, plan: NewPlan, ownerEmail: string): Promise<boolean> {
  const returned = await takeNewPlan(client, plan, ownerEmail);
  if (!returned) return false;
  await record("stripe sync", "came back", { businessId: client.id, detail: plan.label });
  const attempt = async <T>(step: string, run: () => Promise<T>) => run().catch(async (error: Error) => {
    await record("stripe sync", `paid follow-up failed: ${step}`, { businessId: client.id, detail: error.message });
    await flagPaidStepFailed(returned, step, error, plan.subscriptionId);
  });
  await attempt("takedown card", () => closeFlagsOn(client.id, ["other"], "They signed up again.", "stripe sync", takedownHeadline(returned)));
  const previousOwner = await attempt("portal", () => reopenPortal(returned, ownerEmail));
  const to = ownerEmail || (await clientSite(client.slug))?.ownerEmail || returned.ownerEmail || returned.email;
  await attempt("welcome email", () => sendWelcome(returned, to, plan.startedAt));
  await flagReturn(returned, plan.label, previousOwner ?? "");
  return true;
}
