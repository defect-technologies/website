import "server-only";
import { and, eq } from "drizzle-orm";
import { record } from "../activity";
import { flagPaidStepFailed, flagReturn, takedownHeadline } from "../alerts/money";
import { closeFlagsOn } from "../bots/flags";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { sendWelcome } from "../onboarding/welcome";
import { clientSite, openPortal } from "../sites/clientSites";
import { normalizeEmail } from "../sites/siteEditors";

export type NewPlan = { subscriptionId: string; customerId: string; label: string; startedAt: Date };

/**
 * Only one of the requests that see the new plan wins: the record must still hold the plan it replaces.
 * `ownerEmail` is the address the account already has, or the payer's when it has none yet.
 */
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
      ownerEmail,
      ...(setAside && { stage: client.launchedAt ? ("live" as const) : ("paid" as const) }),
      updatedAt: new Date(),
    })
    .where(and(eq(businesses.id, client.id), eq(businesses.stripeSubscriptionId, client.stripeSubscriptionId)))
    .returning();
  return claimed ?? null;
}

/**
 * A client whose plan ended has a new one, from the welcome page or made by hand in Stripe. `paidAt` stays the first
 * payment's date, which the Terms' twelve months count from. `payerEmail` is empty when no checkout named one.
 * A checkout never changes who owns an account: anyone with the welcome link can pay, so another address is only
 * reported to the founders. False when another request has already recorded the plan.
 */
export async function welcomeBack(client: Business, plan: NewPlan, payerEmail: string): Promise<boolean> {
  const site = await clientSite(client.slug);
  const payer = normalizeEmail(payerEmail);
  const returned = await takeNewPlan(client, plan, client.ownerEmail || site?.ownerEmail || payer);
  if (!returned) return false;
  await record("stripe sync", "came back", { businessId: client.id, detail: plan.label });
  const attempt = async (step: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      await record("stripe sync", `paid follow-up failed: ${step}`, { businessId: client.id, detail: (error as Error).message });
      await flagPaidStepFailed(returned, step, error as Error, plan.subscriptionId);
    }
  };
  const owner = site?.ownerEmail || returned.ownerEmail || returned.email;
  await attempt("takedown card", () => closeFlagsOn(client.id, ["other"], "They signed up again.", "stripe sync", takedownHeadline(returned)));
  if (!site) await attempt("portal", () => openPortal(returned, owner, "stripe sync"));
  await attempt("welcome email", () => sendWelcome(returned, owner, plan.startedAt));
  await flagReturn(returned, plan.label, { payer, owner: normalizeEmail(owner) });
  return true;
}
