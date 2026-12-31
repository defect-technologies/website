import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { businessDaysSince } from "@/lib/businessDays";
import { planDate } from "@/lib/cancellation";
import { FILES_BUYOUT_FEE } from "@/content/welcome";
import type { FlagTopic } from "@/lib/flags";
import { raiseFlag, type NewFlag } from "../bots/flags";
import { db } from "../db/client";
import { businesses, settings, type Business } from "../db/schema";
import { env } from "../env";
import { emailFounders } from "../flags/notify";

/** A paid client still not live after this many business days is a founder's to chase. */
export const LAUNCH_WITHIN_BUSINESS_DAYS = 2;
const PAST_DUE_KEY = "alert.past-due";
const PAST_DUE_SINCE_KEY = "alert.past-due-since";
const PAST_DUE_14_KEY = "alert.past-due-14";
/** How long the notice we send a client with a failed payment gives them. */
const PAST_DUE_NOTICE_DAYS = 14;
const TAKEDOWN_KEY = "alert.takedown";
const UNLAUNCHED_KEY = "alert.unlaunched";
const SECOND_PLAN_KEY = "alert.second-plan";
const UNPAID_KEY = "alert.payment-unpaid";
const UNMATCHED_KEY = "alert.payment-unmatched";
const UNRECORDED_KEY = "alert.payment-unrecorded";
const STEP_FAILED_KEY = "alert.paid-step-failed";

type Client = Pick<Business, "id" | "businessName" | "slug">;

const nameOf = (client: Client) => (client.businessName || client.slug).slice(0, 40);
const adminLink = (client: Client) => new URL(`/admin/business/${client.id}`, env.siteUrl()).toString();
/** A card about no lead joins another only when its link matches, so each payment gets a link of its own. */
const paymentLink = (sessionId: string) => new URL(`/admin/money?payment=${sessionId}`, env.siteUrl()).toString();

type MoneyFlag = { headline: string; topic: FlagTopic; details: string } & ({ needs: "nothing" } | { needs: "fix"; ask: string });

/**
 * Opens a card on the founders' review queue and emails them now. A card that just became urgent emails them through
 * raiseFlag; any other money card is emailed here, since its place in the evening digest is too late to hear about money.
 */
async function tellFounders(client: Client | null, money: MoneyFlag, link = client ? adminLink(client) : "") {
  const flag: NewFlag = { options: [], fixer: "either", urgent: money.needs === "fix", ask: "", link, ...money };
  const { alerted } = await raiseFlag("overseer", client?.id ?? null, flag);
  if (!alerted) await emailFounders(money.headline, [money.details, `See it here: ${link}`].join("\n\n"));
}

/** Never lets a failed card or email stop the payment, sync or launch that raised it. */
async function safely(what: string, tell: () => Promise<void>) {
  await tell().catch((error) => console.error(`[money] telling the founders about ${what}`, error));
}

function paymentCard(client: Client & Pick<Business, "stage">, plan: string): MoneyFlag {
  const paid = `${client.businessName} paid for their plan (${plan}).`;
  if (client.stage === "opted_out") {
    return { headline: `${nameOf(client)} paid after opting out`, needs: "fix", ask: "Check with them before anyone sends more email.", topic: "billing", details: `${paid} They had asked us to stop emailing them.` };
  }
  return { headline: `${nameOf(client)} signed up at ${plan}`, needs: "nothing", topic: "billing", details: `${paid} The Onboarding bot takes it from here.` };
}

export function tellFoundersOfPayment(client: Client & Pick<Business, "stage">, plan: string) {
  return safely("a payment", () => tellFounders(client, paymentCard(client, plan)));
}

const STEP_FIX: Record<string, string> = {
  portal: "Open their portal by hand on their business page, with the email they paid with.",
  stage: "Move the lead to Paid in Details.",
  "welcome email": "Check Sent in Gmail. If it is not there and their page shows it as not confirmed, send it by hand. If their page shows no welcome email, check that hello@defect.tech is connected, and the next sync sends it.",
};

/** The sync retries a failing step every half hour, so the founders hear of each client's step once. */
export function flagPaidStepFailed(client: Client, step: string, error: Error, returningPlan = "") {
  const retry = returningPlan ? "This is a returning client, so the sync does not try it again." : "The sync tries it again every half hour.";
  return onceEach(STEP_FAILED_KEY, [[client.id, step, returningPlan].filter(Boolean).join(":")], String, () =>
    tellFounders(client, {
      headline: `${nameOf(client)} paid, but their ${step} didn't go through`,
      needs: "fix",
      ask: (!returningPlan && STEP_FIX[step]) || "Finish this step by hand.",
      topic: "launch",
      details: `After the payment, the ${step} step failed: ${error.message}. ${retry}`,
    }),
  );
}

function cancellationCard(client: Client, { onlineUntil, unpaid }: { onlineUntil: Date; unpaid: boolean }): MoneyFlag {
  if (unpaid) {
    return {
      headline: `${nameOf(client)}'s plan ended because payment failed`,
      needs: "fix",
      ask: "Email them, and decide when to take the site offline.",
      topic: "billing",
      details: `Stripe ended ${client.businessName}'s plan after the payment kept failing.`,
    };
  }
  return {
    headline: `${nameOf(client)} cancelled their plan`,
    needs: "nothing",
    topic: "billing",
    details: `Their site stays online until ${planDate(onlineUntil)}: at least 30 days after they cancelled, or to the end of the paid period if later. We'll remind you then.`,
  };
}

export function flagCancellation(client: Client, ending: { onlineUntil: Date; unpaid: boolean }) {
  return safely("a cancellation", () => tellFounders(client, cancellationCard(client, ending)));
}

export const takedownHeadline = (client: Client) => `Time to take ${nameOf(client)}'s site offline`;

/** Once for each client and plan, so a client who came back and left again is flagged again. */
export function flagTakedowns(clients: (Client & { stripeSubscriptionId: string | null })[]) {
  return onceEach(TAKEDOWN_KEY, clients, (client) => `${client.id}:${client.stripeSubscriptionId}`, (client) =>
    tellFounders(client, {
      headline: takedownHeadline(client),
      needs: "fix",
      ask: "Follow Offboarding in site-workflow.md.",
      topic: "other",
      details: `Offer them their content. Give them the site's files if their plan ran for 12 months or they paid the $${FILES_BUYOUT_FEE} fee. Move their domain, remove the Vercel project, remove their editors under Sites, then delete their content and photos.`,
    }),
  );
}

/** A client who signed up again. A payer who isn't the owner on file is named, for a founder to decide who owns the site. */
export function flagReturn(client: Client, plan: string, { payer, owner }: { payer: string; owner: string }) {
  const otherPayer =
    payer && payer !== owner ? ` They paid with ${payer}, and the sign-in address is still ${owner}. If ${payer} should own the site, change the owner under Sites.` : "";
  return safely("a returning client", () =>
    tellFounders(client, {
      headline: `${nameOf(client)} signed up again`,
      needs: "fix",
      ask: "Check their site is still online, and launch it again if you took it down.",
      topic: "billing",
      details: `${client.businessName} started a new plan (${plan}).${otherPayer}`,
    }),
  );
}

async function readIds(key: string): Promise<Set<string>> {
  const [row] = await (await db()).select().from(settings).where(eq(settings.key, key));
  return new Set((row?.value as string[] | undefined) ?? []);
}

async function saveIds(key: string, ids: Set<string>) {
  const value = [...ids];
  await (await db()).insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

/** Runs `tell` once for each id, across sync runs. */
export async function onceEach<T>(key: string, items: T[], idOf: (item: T) => string, tell: (item: T) => Promise<void>): Promise<number> {
  const told = await readIds(key);
  const fresh = items.filter((item) => !told.has(idOf(item)));
  if (fresh.length === 0) return 0;
  for (const item of fresh) {
    await safely(key, () => tell(item));
    told.add(idOf(item));
  }
  await saveIds(key, told);
  return fresh.length;
}

export function flagSecondPlan(client: Client & { subscriptionId?: string | null; stripeSubscriptionId?: string | null }, subscriptionId: string) {
  const first = client.subscriptionId ?? client.stripeSubscriptionId;
  return onceEach(SECOND_PLAN_KEY, [subscriptionId], String, () =>
    tellFounders(client, {
      headline: `${nameOf(client)} is being charged for two plans`,
      needs: "fix",
      ask: "Cancel the newer plan in Stripe and refund its charge.",
      topic: "other",
      details: `${client.businessName} has two running plans in Stripe. The one on record is ${first}, and the other is ${subscriptionId}.`,
    }),
  );
}

export function flagPaidAgain(client: Client, subscriptionId: string) {
  return onceEach(SECOND_PLAN_KEY, [subscriptionId], String, () =>
    tellFounders(client, {
      headline: `${nameOf(client)} paid again after cancelling`,
      needs: "fix",
      ask: "Check their plans in Stripe and keep their site up.",
      topic: "billing",
      details: `${client.businessName} cancelled, then started a new plan (${subscriptionId}) through a payment link. Their record still shows the cancelled plan.`,
    }),
  );
}

export function flagUnpaidCheckout(sessionId: string, client: Client | undefined) {
  return onceEach(UNPAID_KEY, [sessionId], String, () =>
    tellFounders(
      client ?? null,
      {
        headline: client ? `${nameOf(client)}'s payment hasn't arrived yet` : "A payment hasn't arrived yet",
        needs: "fix",
        ask: "Check the payment in Stripe before launching.",
        topic: "billing",
        details: `The checkout ${sessionId} finished, but Stripe hasn't received the money.`,
      },
      client ? adminLink(client) : paymentLink(sessionId),
    ),
  );
}

export function flagUnmatchedPayment(sessionId: string, payerEmail: string) {
  return onceEach(UNMATCHED_KEY, [sessionId], String, () =>
    tellFounders(
      null,
      {
        headline: "A payment came in that matches no client",
        needs: "fix",
        ask: "Find the payer in Stripe, then add them as a client or refund the payment.",
        topic: "billing",
        details: `Checkout ${sessionId}, paid by ${payerEmail || "an unknown email address"}.`,
      },
      paymentLink(sessionId),
    ),
  );
}

export function flagUnrecordedPayment(sessionId: string, error: Error) {
  return onceEach(UNRECORDED_KEY, [sessionId], String, () =>
    tellFounders(
      null,
      {
        headline: "A payment couldn't be recorded",
        needs: "fix",
        ask: "Check the checkout in Stripe. The sync tries it again every half hour.",
        topic: "billing",
        details: `Recording checkout ${sessionId} failed: ${error.message}.`,
      },
      paymentLink(sessionId),
    ),
  );
}

function missedPaymentCard(client: Client): MoneyFlag {
  const billing = new URL("/portal/billing", env.siteUrl()).toString();
  return {
    headline: `${nameOf(client)}'s payment didn't go through`,
    needs: "fix",
    ask: `Today, email them: "Your last payment didn't go through. Please update your card from Billing at ${billing} within ${PAST_DUE_NOTICE_DAYS} days, or we may pause your site."`,
    topic: "billing",
    details: "Their Stripe plan is past due: the last charge failed.",
  };
}

/** Flags each client once when they go past due, and again only if they recover and fall behind again. */
async function flagNewlyPastDue(pastDue: Client[], current: string[]) {
  const flagged = await readIds(PAST_DUE_KEY);
  for (const id of current) flagged.delete(id);
  for (const client of pastDue.filter((candidate) => !flagged.has(candidate.id))) {
    await safely("a missed payment", () => tellFounders(client, missedPaymentCard(client)));
    flagged.add(client.id);
  }
  await saveIds(PAST_DUE_KEY, flagged);
}

/** When each client now past due was first seen so, by business ID. */
async function pastDueSince(pastDue: Client[], now: Date): Promise<Record<string, string>> {
  const database = await db();
  const [row] = await database.select().from(settings).where(eq(settings.key, PAST_DUE_SINCE_KEY));
  const before = (row?.value ?? {}) as Record<string, string>;
  const value = Object.fromEntries(pastDue.map((client) => [client.id, before[client.id] ?? now.toISOString()]));
  await database.insert(settings).values({ key: PAST_DUE_SINCE_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } });
  return value;
}

async function flagStillPastDue(pastDue: Client[], now: Date) {
  const since = await pastDueSince(pastDue, now);
  const overdue = pastDue.filter((client) => now.getTime() - new Date(since[client.id]).getTime() >= PAST_DUE_NOTICE_DAYS * 24 * 60 * 60 * 1000);
  await onceEach(PAST_DUE_14_KEY, overdue, (client) => `${client.id}:${since[client.id]}`, (client) =>
    tellFounders(client, {
      headline: `${nameOf(client)} still hasn't paid after ${PAST_DUE_NOTICE_DAYS} days`,
      needs: "fix",
      ask: `If they had our notice ${PAST_DUE_NOTICE_DAYS} days ago, you may pause the site until they pay.`,
      topic: "other",
      details: "Their Stripe plan is still past due.",
    }),
  );
}

export async function flagPastDueClients(pastDue: Client[], current: string[], now = new Date()) {
  await flagNewlyPastDue(pastDue, current);
  await flagStillPastDue(pastDue, now);
}

async function paidNotLaunched() {
  return (await db())
    .select({ id: businesses.id, businessName: businesses.businessName, slug: businesses.slug, paidAt: businesses.paidAt })
    .from(businesses)
    .where(and(isNotNull(businesses.paidAt), isNull(businesses.launchedAt), isNull(businesses.cancelledAt), eq(businesses.stage, "paid")));
}

/** Flags, once each, a client who paid more than two business days ago and whose site isn't live yet. */
export async function flagUnlaunchedClients(now = new Date()): Promise<number> {
  const late = (await paidNotLaunched()).filter((client) => client.paidAt && businessDaysSince(client.paidAt, now) > LAUNCH_WITHIN_BUSINESS_DAYS);
  return onceEach(UNLAUNCHED_KEY, late, (client) => client.id, (client) =>
    tellFounders(client, {
      headline: `${nameOf(client)} paid but their site isn't live yet`,
      needs: "fix",
      ask: "See what the launch is waiting on and press Launch site, or tell the Onboarding bot what's missing.",
      topic: "launch",
      details: `They paid more than ${LAUNCH_WITHIN_BUSINESS_DAYS} business days ago and the site hasn't launched.`,
    }),
  );
}
