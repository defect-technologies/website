import "server-only";
import { createHash } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { CHARGING_STATUSES, planHasEnded } from "@/lib/cancellation";
import { keptFor } from "@/lib/keptFor";
import { record } from "../activity";
import { welcomeBack } from "../clients/returningClient";
import { db } from "../db/client";
import { businesses, clientSites, messages, settings, type Business } from "../db/schema";
import { env } from "../env";
import { advanceStage, businessById } from "../leads/businesses";
import { ensurePriceArm } from "../leads/priceArm";
import { openPortal } from "../sites/clientSites";
import { sendWelcome } from "../onboarding/welcome";
import {
  flagPaidAgain,
  flagPaidStepFailed,
  flagSecondPlan,
  flagUnlaunchedClients,
  flagUnmatchedPayment,
  flagUnpaidCheckout,
  flagUnrecordedPayment,
  tellFoundersOfPayment,
} from "../alerts/money";
import { agreeAtCheckout } from "../portal/recordingChoice";
import { stagesBefore } from "@/lib/stages";
import { getJson, integration, OUTSIDE_CALL_TIMEOUT_MS } from "./result";

const API = "https://api.stripe.com/v1";
const SYNC_KEY = "sync.stripe";
const CHECKOUT_SESSION_ID = /^cs_[A-Za-z0-9_]+$/;
/** The checkout's metadata key that holds when the owner agreed to the Terms of Service. */
export const TERMS_ACCEPTED_KEY = "terms_accepted_at";
/** When the owner ticked the box that also names the Privacy Policy and recording. Earlier checkouts, whose box named only the Terms, lack it. */
export const RECORDING_AGREED_KEY = "recording_agreed_at";

type Price = { unit_amount: number | null; recurring: { interval: "month" | "year" } | null };
type PlanItem = { price: Price; quantity?: number };
type Subscription = {
  id: string;
  items: { data: PlanItem[] };
  latest_invoice?: { subtotal?: number; total_discount_amounts?: { amount: number }[] | null } | string | null;
};
/** A checkout's subscription, expanded: Stripe creates it the moment the checkout completes. */
type CreatedSubscription = { id: string; created: number; status: string; customer: string; items: { data: PlanItem[] }; metadata?: { lead_id?: string } };
type CheckoutSession = {
  id: string;
  created: number;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  client_reference_id: string | null;
  customer: string | null;
  subscription: string | CreatedSubscription | null;
  amount_total: number | null;
  customer_details: { email: string | null } | null;
  metadata?: Record<string, string> | null;
};

export function stripe<T>(path: string) {
  return getJson<T>(`${API}${path}`, { Authorization: `Bearer ${env.stripeKey()}` });
}

/** Every item of a Stripe list, page after page. The path carries its own query. */
export async function allPages<T extends { id: string }>(path: string): Promise<T[]> {
  const found: T[] = [];
  let startingAfter = "";
  for (;;) {
    const page = await stripe<{ data: T[]; has_more: boolean }>(`${path}${startingAfter}`);
    found.push(...page.data);
    const last = page.data.at(-1);
    if (!page.has_more || !last) return found;
    startingAfter = `&starting_after=${last.id}`;
  }
}

function monthlyCents({ price, quantity = 1 }: PlanItem) {
  const amount = (price.unit_amount ?? 0) * quantity;
  return price.recurring?.interval === "year" ? amount / 12 : amount;
}

export type StripeSummary = { active: number; monthlyRevenue: number; yearly: number };

/** Kept for a minute: Money shows the income on each view, and a subscription changes a few times a month. */
const activeSubscriptions = keptFor(60, () => allPages<Subscription>("/subscriptions?status=active&limit=100&expand[]=data.latest_invoice"));

/** The share of the list price the client really pays, read from what their latest invoice took off. */
function discountFactor({ latest_invoice: invoice }: Subscription) {
  if (!invoice || typeof invoice !== "object" || !invoice.subtotal) return 1;
  const discount = (invoice.total_discount_amounts ?? []).reduce((sum, { amount }) => sum + amount, 0);
  return 1 - discount / invoice.subtotal;
}

const monthlyCentsAfterDiscount = (subscription: Subscription) => subscription.items.data.reduce((sum, item) => sum + monthlyCents(item), 0) * discountFactor(subscription);

export function stripeSummary() {
  return integration({ STRIPE_API_KEY: env.stripeKey() }, async (): Promise<StripeSummary> => {
    const subscriptions = await activeSubscriptions();
    return {
      active: subscriptions.length,
      monthlyRevenue: Math.round(subscriptions.reduce((sum, subscription) => sum + monthlyCentsAfterDiscount(subscription), 0)) / 100,
      yearly: subscriptions.flatMap((subscription) => subscription.items.data).filter((item) => item.price.recurring?.interval === "year").length,
    };
  });
}

/** The plan's list price, so a promo code doesn't change what the client is on: $59/month or $708/year. */
export function planLabel(item: PlanItem | undefined, totalCents: number | null) {
  if (item?.price.unit_amount != null && item.price.recurring) return `$${(item.price.unit_amount * (item.quantity ?? 1)) / 100}/${item.price.recurring.interval}`;
  const dollars = (totalCents ?? 0) / 100;
  return dollars >= 500 ? `$${dollars}/year` : `$${dollars}/month`;
}

function planFor({ subscription, amount_total }: CheckoutSession) {
  return planLabel(typeof subscription === "object" ? subscription?.items?.data[0] : undefined, amount_total);
}

async function businessByPayerEmail(session: CheckoutSession, all: Business[]): Promise<Business | undefined> {
  const email = session.customer_details?.email?.toLowerCase();
  const byEmail = all.find((b) => email && b.email === email);
  // The list was read once for the whole sync, so the match is read again in case an earlier checkout just paid it.
  return byEmail ? ((await businessById(byEmail.id)) ?? undefined) : undefined;
}

/**
 * Stripe lists checkouts by when they were opened, not when they were paid, so a sync looks back this far
 * past its last run to find a checkout that was opened early and paid later.
 */
const CHECKOUT_LOOKBACK_SECONDS = 25 * 60 * 60;
/** A paid client whose portal, stage or welcome email is missing is only fixed this long after paying, so a client who paid before the welcome email existed is never mailed. */
const RECOVERY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** A payment being recorded right now is left to the request that is recording it. */
const RECOVERY_SETTLE_MS = 10 * 60 * 1000;

/**
 * What follows a payment: the client's portal, the paid stage and the welcome email. Each step can be run again
 * and does nothing when it already happened. A step that fails is flagged and the others still run.
 */
async function finishPaidFollowUps(business: Business, ownerEmail: string) {
  const steps: [string, () => Promise<unknown>][] = [
    ["portal", () => openPortal(business, ownerEmail, "stripe sync")],
    ["stage", () => advanceStage(business.id, "paid")],
    ["welcome email", () => sendWelcome(business, ownerEmail || business.email)],
  ];
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (error) {
      await record("stripe sync", `paid follow-up failed: ${name}`, { businessId: business.id, detail: (error as Error).message });
      await flagPaidStepFailed(business, name, error as Error);
    }
  }
}

const subscriptionIdOf = ({ subscription }: CheckoutSession) => (typeof subscription === "string" ? subscription : (subscription?.id ?? null));

/**
 * When the checkout completed. A session records only when it opened, so this is when Stripe created its subscription,
 * which happens on completion. Without one, it is the moment we saw it complete.
 */
export function completedAt({ subscription }: Pick<CheckoutSession, "subscription">, now = new Date()): Date {
  return subscription && typeof subscription === "object" ? new Date(subscription.created * 1000) : now;
}

/** A payment brings back a lead that was lost or opted out before it. A client who cancelled stays where they are. */
const isSetAside = ({ stage, cancelledAt }: Business) => (stage === "lost" || stage === "opted_out") && !cancelledAt;

/**
 * Records the payment once. The welcome page's return and the half-hourly sync can both see the
 * same checkout, so only the one that sets paidAt records it. The follow-ups that a failure leaves
 * undone are finished by the next sync.
 */
async function markPaid(session: CheckoutSession, business: Business) {
  const payerEmail = (session.customer_details?.email ?? "").toLowerCase();
  const claimed = await (await db())
    .update(businesses)
    .set({
      paidAt: completedAt(session),
      plan: planFor(session),
      stripeCustomerId: session.customer,
      stripeSubscriptionId: subscriptionIdOf(session),
      // The welcome page asks for the account email before checkout, so the payer's email is the owner's.
      ownerEmail: payerEmail || business.ownerEmail,
      // Only the payment itself does this, so a client who opts out afterwards stays opted out.
      ...(isSetAside(business) && { stage: "paid" as const }),
      updatedAt: new Date(),
    })
    .where(and(eq(businesses.id, business.id), isNull(businesses.paidAt)))
    .returning({ id: businesses.id });
  if (claimed.length === 0) return;
  await record("stripe sync", "paid", { businessId: business.id, detail: planFor(session) });
  await tellFoundersOfPayment(business, planFor(session));
  await keepRecordingAnswer(session, business);
  await finishPaidFollowUps(business, payerEmail || business.ownerEmail);
}

/** The payer ticked the box, so the answer is theirs. It matters only once they own a site. */
async function keepRecordingAnswer(session: CheckoutSession, business: Business) {
  if (!session.metadata?.[RECORDING_AGREED_KEY]) return;
  const payer = session.customer_details?.email ?? "";
  // The portal asks anyone with no answer, so a failure here must not hold up their payment.
  await agreeAtCheckout(payer).catch((error) => console.error("[welcome] Recording answer not kept", business.slug, error));
}

const isCanceled = ({ subscription }: CheckoutSession) => typeof subscription === "object" && subscription?.status === "canceled";

/** A checkout that started a charging plan after the client's last one ended: they signed up again. */
function isComeback({ subscription }: CheckoutSession, client: Business): boolean {
  if (!subscription || typeof subscription !== "object" || !planHasEnded(client)) return false;
  return CHARGING_STATUSES.includes(subscription.status) && subscription.created * 1000 > client.planEndsAt!.getTime();
}

async function comeBack(session: CheckoutSession, client: Business) {
  await keepRecordingAnswer(session, client);
  const plan = { subscriptionId: subscriptionIdOf(session)!, customerId: session.customer!, label: planFor(session), startedAt: completedAt(session) };
  return welcomeBack(client, plan, (session.customer_details?.email ?? "").toLowerCase());
}

async function recentlyPaidClients(): Promise<Business[]> {
  return (await db())
    .select()
    .from(businesses)
    .where(and(isNotNull(businesses.paidAt), gte(businesses.paidAt, new Date(Date.now() - RECOVERY_WINDOW_MS)), lt(businesses.updatedAt, new Date(Date.now() - RECOVERY_SETTLE_MS))));
}

async function idsWith(table: typeof clientSites | typeof messages, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await (await db())
    .select({ id: table.businessId })
    .from(table)
    .where(and(inArray(table.businessId, ids), table === messages ? eq(messages.kind, "welcome") : undefined));
  return new Set(rows.map((row) => row.id).filter((id): id is string => Boolean(id)));
}

/** Finishes the follow-ups of clients who paid recently and still lack their portal, the paid stage or the welcome email. */
async function recoverPaidFollowUps() {
  const paid = await recentlyPaidClients();
  const ids = paid.map((business) => business.id);
  const [withPortal, withWelcome] = await Promise.all([idsWith(clientSites, ids), idsWith(messages, ids)]);
  const early = stagesBefore("paid");
  const unfinished = paid.filter((business) => {
    if (planHasEnded(business)) return false;
    const needsPortal = Boolean(business.ownerEmail && business.previewUrl) && !withPortal.has(business.id);
    return needsPortal || early.includes(business.stage) || !withWelcome.has(business.id);
  });
  for (const business of unfinished) await finishPaidFollowUps(business, business.ownerEmail);
  return unfinished.length;
}

async function lastSync(): Promise<number> {
  const [row] = await (await db()).select().from(settings).where(eq(settings.key, SYNC_KEY));
  return (row?.value as number | undefined) ?? Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60;
}

async function saveSync(seconds: number) {
  await (await db())
    .insert(settings)
    .values({ key: SYNC_KEY, value: seconds })
    .onConflictDoUpdate({ target: settings.key, set: { value: seconds, updatedAt: new Date() } });
}

const completedCheckoutsSince = (since: number) =>
  allPages<CheckoutSession>(`/checkout/sessions?status=complete&limit=100&created[gte]=${since - CHECKOUT_LOOKBACK_SECONDS}&expand[]=data.subscription`);

/** A completed checkout whose payment is still on its way has bought nothing yet. */
const moneyArrived = (session: CheckoutSession) => session.payment_status !== "unpaid";

/** A payment link carries no lead ID and makes a new customer, so only its checkout ties that plan to the client. */
function isSecondPlanFromPaymentLink(session: CheckoutSession, client: Business) {
  const { subscription, customer } = session;
  if (isCanceled(session)) return false;
  if (!subscription || typeof subscription !== "object" || subscription.id === client.stripeSubscriptionId) return false;
  return !subscription.metadata?.lead_id && customer !== client.stripeCustomerId;
}

const flagPlanFromPaymentLink = (client: Business, subscriptionId: string) =>
  client.cancelledAt ? flagPaidAgain(client, subscriptionId) : flagSecondPlan(client, subscriptionId);

type Recorded = "recorded" | "skipped" | { failedAt: number };

async function applyCheckout(session: CheckoutSession, all: () => Promise<Business[]>): Promise<"recorded" | "skipped"> {
  const subscriptionId = subscriptionIdOf(session);
  if (!subscriptionId) return "skipped";
  const byReference = session.client_reference_id ? await businessById(session.client_reference_id) : null;
  const business = byReference ?? (await businessByPayerEmail(session, await all()));
  if (!moneyArrived(session)) {
    await flagUnpaidCheckout(session.id, business);
    return "skipped";
  }
  if (!business) {
    await flagUnmatchedPayment(session.id, session.customer_details?.email ?? "");
    return "skipped";
  }
  if (!business.paidAt) {
    await markPaid(session, business);
    return "recorded";
  }
  if (isComeback(session, business)) return (await comeBack(session, business)) ? "recorded" : "skipped";
  // A second plan made with this lead's ID or customer is found in the subscription list instead.
  if (isSecondPlanFromPaymentLink(session, business)) await flagPlanFromPaymentLink(business, subscriptionId);
  return "skipped";
}

/** Records one checkout. A failure is noted and does not stop the checkouts after it. */
async function recordCheckout(session: CheckoutSession, all: () => Promise<Business[]>): Promise<Recorded> {
  try {
    return await applyCheckout(session, all);
  } catch (error) {
    await record("stripe sync", "checkout not recorded", { detail: `${session.id}: ${(error as Error).message}`, priority: "urgent" });
    await flagUnrecordedPayment(session.id, error as Error);
    return { failedAt: session.created };
  }
}

/** Completed checkouts since the last run. The preview's checkout link carries the lead's ID as client_reference_id. */
export function syncPayments() {
  return integration({ STRIPE_API_KEY: env.stripeKey() }, async () => {
    const since = await lastSync();
    const startedAt = Math.floor(Date.now() / 1000);
    const data = await completedCheckoutsSince(since);
    let everyone: Promise<Business[]> | undefined;
    const all = async () => (everyone ??= db().then((database) => database.select().from(businesses)));
    const outcomes: Recorded[] = [];
    for (const session of data) outcomes.push(await recordCheckout(session, all));
    const failedTimes = outcomes.flatMap((outcome) => (typeof outcome === "object" ? [outcome.failedAt] : []));
    // The next sync starts no later than the oldest checkout that failed, so it is read again.
    await saveSync(Math.min(startedAt, ...failedTimes));
    const recovered = await recoverPaidFollowUps();
    const lateLaunches = await flagUnlaunchedClients();
    return { checkouts: data.length, newClients: outcomes.filter((outcome) => outcome === "recorded").length, recovered, lateLaunches };
  });
}

/** A checkout this lead completed that the sync hasn't recorded yet is recorded now. True when one was. */
export async function recordEarlierPayment(business: Business): Promise<boolean> {
  const completed = await completedCheckoutsSince(Math.floor(Date.now() / 1000));
  const earlier = completed.filter((session) => session.client_reference_id === business.id && subscriptionIdOf(session) && !isCanceled(session) && moneyArrived(session));
  for (const session of earlier) await recordCheckout(session, async () => [business]);
  return earlier.length > 0;
}

type RecurringPrice = { id: string; unit_amount: number | null; recurring: { interval: string } | null };

/** The active monthly price for a price arm, found by its amount so it doesn't depend on lookup keys being set. */
async function monthlyPriceFor(dollars: number): Promise<string> {
  const { data } = await stripe<{ data: RecurringPrice[] }>("/prices?active=true&type=recurring&limit=100");
  const price = data.find((candidate) => candidate.unit_amount === dollars * 100 && candidate.recurring?.interval === "month");
  if (!price) throw new Error(`Stripe has no active $${dollars} monthly price.`);
  return price.id;
}

/**
 * A checkout for the welcome page, tagged with the lead's ID so the payment is matched back to it. The page draws the
 * form itself around Stripe's card fields, so the email, the terms box and the promo code are the page's own. A code
 * that makes it free skips the card. Returns the client secret the page loads the checkout with.
 */
export async function startWelcomeCheckout(business: Business, returnUrl: string): Promise<string> {
  if (!env.stripeKey()) throw new Error("STRIPE_API_KEY isn't set.");
  const created = await stripePost<{ client_secret: string }>("/checkout/sessions", {
    ui_mode: "elements",
    mode: "subscription",
    "line_items[0][price]": await monthlyPriceFor((await ensurePriceArm(business)).priceArm),
    "line_items[0][quantity]": "1",
    client_reference_id: business.id,
    allow_promotion_codes: "true",
    payment_method_collection: "if_required",
    "excluded_payment_method_types[0]": "klarna",
    "subscription_data[metadata][lead_id]": business.id,
    return_url: returnUrl,
  });
  if (!created.ok) throw new Error(`Stripe refused the checkout: ${created.body.error?.message ?? "no reason given"}`);
  return created.body.client_secret;
}

/** The owner ticked the box: the time goes in the checkout's metadata, as the record of what they agreed to. */
export async function recordTermsAccepted(sessionId: string, business: Business, acceptedAt = new Date()): Promise<void> {
  if (!CHECKOUT_SESSION_ID.test(sessionId)) throw new Error("That isn't a checkout.");
  const session = await stripe<CheckoutSession>(`/checkout/sessions/${sessionId}`);
  if (session.client_reference_id !== business.id) throw new Error("That checkout is for another business.");
  const updated = await stripePost<object>(`/checkout/sessions/${sessionId}`, {
    [`metadata[${TERMS_ACCEPTED_KEY}]`]: acceptedAt.toISOString(),
    [`metadata[${RECORDING_AGREED_KEY}]`]: acceptedAt.toISOString(),
  });
  if (!updated.ok) throw new Error(`Stripe didn't keep the terms answer: ${updated.body.error?.message ?? "no reason given"}`);
}

export type WelcomeCheckoutStatus = "complete" | "open" | "expired" | "unknown" | "invalid";

/** Where a welcome-page checkout stands once Stripe sends the owner back, recording the payment if it went through. */
export async function finishWelcomeCheckout(sessionId: string, business: Business): Promise<WelcomeCheckoutStatus> {
  if (!CHECKOUT_SESSION_ID.test(sessionId)) return "invalid";
  if (!env.stripeKey()) return "unknown";
  const session = await stripe<CheckoutSession>(`/checkout/sessions/${sessionId}?expand[]=subscription`).catch(() => null);
  if (!session) return "unknown";
  if (session.client_reference_id !== business.id) return "invalid";
  if (session.status !== "complete") return session.status;
  if (!subscriptionIdOf(session)) return "invalid";
  if (!moneyArrived(session)) return "unknown";
  // After a plan has ended, the checkout that started it says nothing about today.
  if (planHasEnded(business) && !isComeback(session, business)) return "expired";
  await recordReturn(session, business).catch((error) => console.error("[welcome] Payment not recorded yet", business.slug, error));
  return "complete";
}

/** True when this checkout was paid with that address, so the page may show the address back to the payer. */
export async function paidWith(sessionId: string, email: string): Promise<boolean> {
  const session = await stripe<CheckoutSession>(`/checkout/sessions/${sessionId}`).catch(() => null);
  return session?.customer_details?.email?.toLowerCase() === email.toLowerCase();
}

/** Records the checkout an owner has just come back from, without waiting for the sync. */
async function recordReturn(session: CheckoutSession, business: Business) {
  if (!business.paidAt) await markPaid(session, business);
  else if (planHasEnded(business)) await comeBack(session, business);
}

const IDEMPOTENCY_WINDOW_MS = 60_000;

/**
 * The same request repeated within a minute (a double click) gets the same key, so Stripe answers it once.
 * A different request, or the same one a minute later, gets a new key and is a new action.
 */
function idempotencyKey(path: string, form: Record<string, string>): string {
  const fields = Object.entries(form).sort(([a], [b]) => a.localeCompare(b));
  const digest = createHash("sha256").update(JSON.stringify([path, fields])).digest("hex");
  return `${digest}-${Math.floor(Date.now() / IDEMPOTENCY_WINDOW_MS)}`;
}

async function stripePost<T>(path: string, form: Record<string, string>): Promise<{ ok: boolean; body: T & { error?: { message?: string } } }> {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.stripeKey()}`, "content-type": "application/x-www-form-urlencoded", "Idempotency-Key": idempotencyKey(path, form) },
    body: new URLSearchParams(form),
    cache: "no-store",
    signal: AbortSignal.timeout(OUTSIDE_CALL_TIMEOUT_MS),
  });
  return { ok: response.ok, body: (await response.json()) as T & { error?: { message?: string } } };
}

/** What a client can do on their billing page. Created once, the first time a link is asked for, if the account has no portal settings yet. */
const PORTAL_FEATURES: Record<string, string> = {
  "business_profile[headline]": "Defect Technologies: your website plan",
  "features[invoice_history][enabled]": "true",
  "features[payment_method_update][enabled]": "true",
  "features[customer_update][enabled]": "true",
  "features[customer_update][allowed_updates][0]": "email",
  "features[customer_update][allowed_updates][1]": "address",
  "features[subscription_cancel][enabled]": "true",
  "features[subscription_cancel][mode]": "at_period_end",
};

async function ensurePortalConfiguration() {
  const { data } = await stripe<{ data: { id: string; is_default: boolean }[] }>("/billing_portal/configurations?is_default=true&limit=1");
  if (data.length > 0) return;
  const created = await stripePost<{ id: string }>("/billing_portal/configurations", PORTAL_FEATURES);
  if (!created.ok) throw new Error(`Stripe refused the billing page settings: ${created.body.error?.message ?? "no reason given"}`);
}

type ArmPrice = { id: string; product: string; lookup_key: string | null; metadata?: Record<string, string> };
type PortalConfiguration = { id: string; active: boolean; metadata: Record<string, string> | null };

/** The price test arm ($59 or $79) of the customer's current plan, from its price's metadata or lookup key. */
async function currentArm(customerId: string): Promise<string | null> {
  const { data } = await stripe<{ data: { items: { data: { price: ArmPrice }[] } }[] }>(`/subscriptions?customer=${encodeURIComponent(customerId)}&status=active&limit=1`);
  const price = data[0]?.items.data[0]?.price;
  return price?.metadata?.price_arm || price?.lookup_key?.match(/^website_(\d+)_/)?.[1] || null;
}

/**
 * Billing page settings that let a client switch between monthly and yearly at their own price,
 * and never to the other arm's: a $59 client sees $59 a month and $708 a year, nothing else.
 * One per arm, found again by its metadata and remade if the arm's prices change.
 */
async function switchingConfiguration(arm: string): Promise<string | null> {
  const keys = [`website_${arm}_month`, `website_${arm}_year`];
  const { data: prices } = await stripe<{ data: ArmPrice[] }>(`/prices?active=true&${keys.map((key) => `lookup_keys[]=${key}`).join("&")}`);
  const ordered = keys.map((key) => prices.find((price) => price.lookup_key === key));
  if (ordered.some((price) => !price)) return null;
  const priceIds = ordered.map((price) => price!.id).join(",");
  const { data: existing } = await stripe<{ data: PortalConfiguration[] }>("/billing_portal/configurations?active=true&limit=100");
  const match = existing.find((config) => config.metadata?.defect_arm === arm && config.metadata?.defect_prices === priceIds);
  if (match) return match.id;
  const created = await stripePost<{ id: string }>("/billing_portal/configurations", {
    ...PORTAL_FEATURES,
    "features[subscription_update][enabled]": "true",
    "features[subscription_update][default_allowed_updates][0]": "price",
    "features[subscription_update][proration_behavior]": "create_prorations",
    "features[subscription_update][products][0][product]": ordered[0]!.product,
    "features[subscription_update][products][0][prices][0]": ordered[0]!.id,
    "features[subscription_update][products][0][prices][1]": ordered[1]!.id,
    "metadata[defect_arm]": arm,
    "metadata[defect_prices]": priceIds,
  });
  if (!created.ok) throw new Error(`Stripe refused the plan-switching settings: ${created.body.error?.message ?? "no reason given"}`);
  return created.body.id;
}

/** The settings for this customer's billing page: plan switching at their own price when it can be set up, else the default. */
async function configurationFor(customerId: string): Promise<string | null> {
  try {
    const arm = await currentArm(customerId);
    return arm ? await switchingConfiguration(arm) : null;
  } catch (error) {
    console.error("[stripe] Plan switching unavailable, opening the billing page without it", error);
    return null;
  }
}

/** A one-time link to the client's Stripe billing page, where they can also switch between monthly and yearly. */
export async function billingPortalLink(customerId: string, returnUrl: string): Promise<string> {
  if (!env.stripeKey()) throw new Error("STRIPE_API_KEY isn't set.");
  const configuration = await configurationFor(customerId);
  if (!configuration) await ensurePortalConfiguration();
  const session = await stripePost<{ url: string }>("/billing_portal/sessions", {
    customer: customerId,
    return_url: returnUrl,
    ...(configuration ? { configuration } : {}),
  });
  if (!session.ok) throw new Error(`Stripe refused the billing link: ${session.body.error?.message ?? "no reason given"}`);
  return session.body.url;
}

type PlanSubscription = {
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  current_period_end?: number;
  items: { data: { price: Price; quantity?: number; current_period_end?: number }[] };
};

export type ClientPlan = {
  cents: number;
  interval: "month" | "year";
  status: string;
  /** When the next charge happens, or when the plan ends if it's cancelled. */
  periodEnd: Date | null;
  ending: boolean;
};

const PLAN_STATUSES = ["active", "past_due", "trialing", "unpaid", "canceled"];

/** The client's current plan from Stripe, or null when they have none. */
export function clientPlan(customerId: string) {
  return integration({ STRIPE_API_KEY: env.stripeKey() }, async (): Promise<ClientPlan | null> => {
    const { data } = await stripe<{ data: PlanSubscription[] }>(`/subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=10`);
    const subscription = PLAN_STATUSES.map((status) => data.find((candidate) => candidate.status === status)).find(Boolean);
    const item = subscription?.items.data[0];
    if (!subscription || !item) return null;
    const periodEnd = item.current_period_end ?? subscription.current_period_end;
    return {
      cents: (item.price.unit_amount ?? 0) * (item.quantity ?? 1),
      interval: item.price.recurring?.interval ?? "month",
      status: subscription.status,
      periodEnd: subscription.cancel_at ? new Date(subscription.cancel_at * 1000) : periodEnd ? new Date(periodEnd * 1000) : null,
      ending: subscription.cancel_at_period_end || Boolean(subscription.cancel_at),
    };
  });
}
