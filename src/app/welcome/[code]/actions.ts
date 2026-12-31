"use server";

import { hasRunningPlan } from "@/lib/cancellation";
import { isTest } from "@/lib/testBusiness";
import { env } from "@/server/env";
import { recordEarlierPayment, recordTermsAccepted, startWelcomeCheckout } from "@/server/integrations/stripe";
import { businessByLinkCode } from "@/server/leads/businesses";
import { recordOwnerStep } from "@/server/leads/ownerSteps";

async function businessThatCanPay(code: string) {
  const business = await businessByLinkCode(code);
  if (!business?.previewUrl || isTest(business) || hasRunningPlan(business)) throw new Error("This welcome link can't start a checkout.");
  return business;
}

/** Asked before a checkout starts or is paid, so an owner who has already paid isn't charged again. */
export async function recordEarlierPaymentAction(code: string): Promise<boolean> {
  const business = await businessByLinkCode(code);
  if (!business || isTest(business)) return false;
  return hasRunningPlan(business) || recordEarlierPayment(business);
}

export async function noteWelcomeOpenedAction(code: string): Promise<void> {
  const business = await businessByLinkCode(code);
  if (business?.previewUrl && !business.paidAt) await recordOwnerStep(business, "welcomed");
}

/** Starts the owner's checkout and hands the page its client secret. The email comes with the payment. */
export async function startCheckoutAction(code: string): Promise<string> {
  const business = await businessThatCanPay(code);
  // Stripe fills in {CHECKOUT_SESSION_ID} itself, so it has to reach Stripe unencoded.
  const returnUrl = `${new URL(`/welcome/${code}/done`, env.siteUrl())}?session_id={CHECKOUT_SESSION_ID}`;
  try {
    return await startWelcomeCheckout(business, returnUrl);
  } catch (error) {
    console.error("[welcome] Checkout didn't start", business.slug, error);
    throw error;
  }
}

/** Runs just before the payment, so a checkout that went through has the time the owner agreed to the terms. */
export async function acceptTermsAction(code: string, sessionId: string): Promise<void> {
  const business = await businessThatCanPay(code);
  await recordOwnerStep(business, "triedToPay");
  await recordTermsAccepted(sessionId, business);
}
