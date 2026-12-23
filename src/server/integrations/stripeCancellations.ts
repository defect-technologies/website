import "server-only";
import { eq, isNotNull } from "drizzle-orm";
import { cancelledAt, type SubscriptionCancelState } from "@/lib/cancellation";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { env } from "../env";
import { flagCancellation, flagPastDueClients, flagSecondPlan } from "../alerts/money";
import { integration } from "./result";
import { allPages } from "./stripe";

type ListedSubscription = SubscriptionCancelState & { id: string; customer: string; created: number; metadata?: { lead_id?: string } };

/** Stripe's statuses for a plan whose last charge failed. */
const PAST_DUE = ["past_due", "unpaid"];
const CHARGING = ["active", "trialing", ...PAST_DUE];

async function everySubscription(): Promise<Map<string, ListedSubscription>> {
  const listed = await allPages<ListedSubscription>("/subscriptions?status=all&limit=100");
  return new Map(listed.map((subscription) => [subscription.id, subscription]));
}

const isCharging = (subscription: ListedSubscription) => CHARGING.includes(subscription.status) && !subscription.cancel_at_period_end && !subscription.cancel_at;

type PlanHolder = { id: string; businessName: string; slug: string; subscriptionId: string | null; stripeCustomerId: string | null };

const plansOf = (client: PlanHolder, subscriptions: ListedSubscription[]) =>
  subscriptions.filter((subscription) => subscription.metadata?.lead_id === client.id || (client.stripeCustomerId && subscription.customer === client.stripeCustomerId));

async function flagSecondSubscriptions(clients: PlanHolder[], subscriptions: Map<string, ListedSubscription>) {
  const listed = [...subscriptions.values()];
  for (const client of clients) {
    const stored = subscriptions.get(client.subscriptionId ?? "");
    if (!stored || !isCharging(stored)) continue;
    for (const extra of plansOf(client, listed).filter((subscription) => subscription.id !== stored.id && isCharging(subscription))) await flagSecondPlan(client, extra.id);
  }
}

const sameMoment = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Keeps each client's cancelledAt in step with their Stripe plan: set when they cancel, cleared if they resume. */
export function syncCancellations() {
  return integration({ STRIPE_API_KEY: env.stripeKey() }, async () => {
    const database = await db();
    const clients = await database
      .select({ id: businesses.id, businessName: businesses.businessName, slug: businesses.slug, subscriptionId: businesses.stripeSubscriptionId, stripeCustomerId: businesses.stripeCustomerId, cancelledAt: businesses.cancelledAt })
      .from(businesses)
      .where(isNotNull(businesses.stripeSubscriptionId));
    if (!clients.length) return { changed: 0 };
    const subscriptions = await everySubscription();
    await flagSecondSubscriptions(clients, subscriptions);
    let changed = 0;
    for (const client of clients) {
      const subscription = subscriptions.get(client.subscriptionId ?? "");
      if (!subscription) continue;
      const next = cancelledAt(subscription);
      if (sameMoment(next, client.cancelledAt)) continue;
      await database.update(businesses).set({ cancelledAt: next, updatedAt: new Date() }).where(eq(businesses.id, client.id));
      await record("stripe sync", next ? "client cancelled" : "client resumed their plan", { businessId: client.id });
      if (next) await flagCancellation(client);
      changed += 1;
    }
    const pastDue = clients.filter((client) => PAST_DUE.includes(subscriptions.get(client.subscriptionId ?? "")?.status ?? ""));
    await flagPastDueClients(pastDue, clients.filter((client) => !pastDue.includes(client)).map((client) => client.id));
    return { changed, pastDue: pastDue.length };
  });
}
