import "server-only";
import { eq, isNotNull } from "drizzle-orm";
import { CHARGING_STATUSES, cancelledAt, PAST_DUE_STATUSES, planEndsAt, planHasEnded, siteOnlineUntil, type SubscriptionCancelState } from "@/lib/cancellation";
import { record } from "../activity";
import { welcomeBack } from "../clients/returningClient";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { env } from "../env";
import { flagCancellation, flagPastDueClients, flagSecondPlan, flagTakedowns } from "../alerts/money";
import { integration } from "./result";
import { allPages, planLabel } from "./stripe";

type PlanItem = NonNullable<Parameters<typeof planLabel>[0]> & { current_period_end?: number };
type ListedSubscription = SubscriptionCancelState & { id: string; customer: string; created: number; metadata?: { lead_id?: string }; items?: { data: PlanItem[] } };
type Plans = Map<string, ListedSubscription>;

async function everySubscription(): Promise<Plans> {
  const listed = await allPages<ListedSubscription>("/subscriptions?status=all&limit=100");
  return new Map(listed.map((subscription) => [subscription.id, subscription]));
}

const isCharging = (subscription: ListedSubscription) => CHARGING_STATUSES.includes(subscription.status) && !subscription.cancel_at_period_end && !subscription.cancel_at;

const plansOf = (client: Business, subscriptions: Plans) =>
  [...subscriptions.values()].filter((subscription) => subscription.metadata?.lead_id === client.id || (client.stripeCustomerId && subscription.customer === client.stripeCustomerId));

const storedPlan = (client: Business, subscriptions: Plans) => subscriptions.get(client.stripeSubscriptionId ?? "");

const isForAnother = (client: Business, subscription: ListedSubscription, taken: Set<string>) =>
  taken.has(subscription.id) || Boolean(subscription.metadata?.lead_id && subscription.metadata.lead_id !== client.id);

/**
 * The plan that took over from a client's ended one. Only a newer plan counts, so the old one is never taken back.
 * One customer can pay for two businesses, so a plan that another client holds or is tagged for is left to them.
 */
function replacementFor(client: Business, subscriptions: Plans, taken: Set<string>): ListedSubscription | undefined {
  const stored = storedPlan(client, subscriptions);
  if (stored?.status !== "canceled") return undefined;
  return plansOf(client, subscriptions)
    .filter((subscription) => CHARGING_STATUSES.includes(subscription.status) && subscription.created > stored.created && !isForAnother(client, subscription, taken))
    .sort((a, b) => b.created - a.created)[0];
}

async function adoptReplacements(clients: Business[], subscriptions: Plans) {
  const taken = new Set(clients.map((client) => client.stripeSubscriptionId ?? ""));
  for (const client of clients) {
    const next = replacementFor(client, subscriptions, taken);
    if (!next) continue;
    taken.add(next.id);
    const plan = { subscriptionId: next.id, customerId: next.customer, label: planLabel(next.items?.data[0], null), startedAt: new Date(next.created * 1000) };
    await welcomeBack(client, plan, "");
  }
}

async function flagSecondSubscriptions(clients: Business[], subscriptions: Plans) {
  for (const client of clients) {
    const stored = storedPlan(client, subscriptions);
    if (!stored || !isCharging(stored)) continue;
    for (const extra of plansOf(client, subscriptions).filter((subscription) => subscription.id !== stored.id && isCharging(subscription))) await flagSecondPlan(client, extra.id);
  }
}

const sameMoment = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Stores when a client cancelled and when their plan ends. The founders hear of it once, when they cancel. */
async function recordEnding(client: Business, subscription: ListedSubscription): Promise<boolean> {
  const next = { cancelledAt: cancelledAt(subscription), planEndsAt: planEndsAt(subscription) };
  if (sameMoment(next.cancelledAt, client.cancelledAt) && sameMoment(next.planEndsAt, client.planEndsAt)) return false;
  await (await db()).update(businesses).set({ ...next, updatedAt: new Date() }).where(eq(businesses.id, client.id));
  if (Boolean(next.cancelledAt) === Boolean(client.cancelledAt)) return true;
  await record("stripe sync", next.cancelledAt ? "client cancelled" : "client resumed their plan", { businessId: client.id });
  const onlineUntil = siteOnlineUntil(next);
  if (onlineUntil) await flagCancellation(client, { onlineUntil, unpaid: subscription.cancellation_details?.reason === "payment_failed" });
  return true;
}

async function recordEndings(clients: Business[], subscriptions: Plans) {
  let changed = 0;
  for (const client of clients) {
    const subscription = storedPlan(client, subscriptions);
    if (subscription && (await recordEnding(client, subscription))) changed += 1;
  }
  return changed;
}

async function flagMissedPayments(clients: Business[], subscriptions: Plans) {
  const pastDue = clients.filter((client) => PAST_DUE_STATUSES.includes(storedPlan(client, subscriptions)?.status ?? ""));
  await flagPastDueClients(pastDue, clients.filter((client) => !pastDue.includes(client)).map((client) => client.id));
  return pastDue.length;
}

/** A site is never taken down while its plan still runs. */
const offlineDue = (client: Business, now = new Date()) => {
  const until = siteOnlineUntil(client);
  return planHasEnded(client, now) && Boolean(until && until <= now);
};

async function subscribedClients(): Promise<Business[]> {
  return (await db()).select().from(businesses).where(isNotNull(businesses.stripeSubscriptionId));
}

/** Keeps each client's record in step with their Stripe plan: cancelled, resumed, ended, replaced or behind on payment. */
export function syncCancellations() {
  return integration({ STRIPE_API_KEY: env.stripeKey() }, async () => {
    const before = await subscribedClients();
    if (!before.length) return { changed: 0 };
    const subscriptions = await everySubscription();
    await adoptReplacements(before, subscriptions);
    const clients = await subscribedClients();
    await flagSecondSubscriptions(clients, subscriptions);
    const changed = await recordEndings(clients, subscriptions);
    const pastDue = await flagMissedPayments(clients, subscriptions);
    await flagTakedowns((await subscribedClients()).filter((client) => offlineDue(client)));
    return { changed, pastDue };
  });
}
