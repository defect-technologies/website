import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

process.env.STRIPE_API_KEY = "sk_test_stand_in";
mock.module("server-only", { namedExports: {} });

type Listed = { id: string; status: string; cancel_at_period_end: boolean; cancel_at: number | null; canceled_at: number | null };
let listed: Listed[] = [];
const realFetch = globalThis.fetch;

test("a cancellation and a missed payment each open a card once", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: listed, has_more: false }), { status: 200 })) as typeof fetch;
  const { db } = await import("../db/client");
  const { businesses, flags } = await import("../db/schema");
  const { syncCancellations } = await import("./stripeCancellations");
  const { eq } = await import("drizzle-orm");
  const database = await db();
  const client = async (n: number) => {
    const [row] = await database.insert(businesses).values({ slug: `client-${n}`, linkCode: `clientcode${n}`, businessName: `Marigold Bakery ${n}`, stage: "live", paidAt: new Date(), stripeSubscriptionId: `sub_${n}` }).returning();
    return row;
  };
  const leaving = await client(1);
  const behind = await client(2);
  const plan = (id: string, status: string, cancelling = false): Listed => ({ id, status, cancel_at_period_end: cancelling, cancel_at: null, canceled_at: cancelling ? 1_790_000_000 : null });
  const cardsOn = (id: string) => database.select().from(flags).where(eq(flags.businessId, id));

  listed = [plan("sub_1", "active", true), plan("sub_2", "past_due")];
  await syncCancellations();
  await database.update(flags).set({ status: "closed" });
  await syncCancellations();

  assert.deepEqual((await cardsOn(leaving.id)).map((card) => card.headline), ["Marigold Bakery 1 cancelled their plan"]);
  const missed = await cardsOn(behind.id);
  assert.equal(missed.length, 1);
  assert.equal(missed[0].priority, "urgent");

  listed = [plan("sub_1", "active", true), plan("sub_2", "active")];
  await syncCancellations();
  listed = [plan("sub_1", "active", true), plan("sub_2", "past_due")];
  await syncCancellations();
  assert.equal((await cardsOn(behind.id)).length, 2);

  globalThis.fetch = realFetch;
  await closeDatabase();
});

test("a second running plan for a client opens one urgent card", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("../db/client");
  const { businesses, flags } = await import("../db/schema");
  const { syncCancellations } = await import("./stripeCancellations");
  const database = await db();
  const [client] = await database
    .insert(businesses)
    .values({ slug: "twice", linkCode: "twicecode", businessName: "Poppy Florist", stage: "live", paidAt: new Date(), stripeSubscriptionId: "sub_a", stripeCustomerId: "cus_a" })
    .returning();
  const plan = (id: string, customer: string, leadId: string) => ({ id, customer, created: 1, metadata: { lead_id: leadId }, status: "active", cancel_at_period_end: false, cancel_at: null, canceled_at: null });
  const serve = (plans: object[]) => (globalThis.fetch = (async () => new Response(JSON.stringify({ data: plans, has_more: false }), { status: 200 })) as typeof fetch);

  serve([plan("sub_a", "cus_a", client.id), { ...plan("sub_old", "cus_a", client.id), status: "canceled" }, plan("sub_other", "cus_z", "someone-else")]);
  await syncCancellations();
  assert.equal((await database.select().from(flags)).length, 0);

  serve([plan("sub_a", "cus_a", client.id), plan("sub_b", "cus_b", client.id)]);
  await syncCancellations();
  await syncCancellations();

  const cards = await database.select().from(flags);
  assert.deepEqual(cards.map((card) => card.headline), ["Poppy Florist is being charged for two plans"]);
  assert.equal(cards[0].priority, "urgent");

  globalThis.fetch = realFetch;
  await closeDatabase();
});

const DAY = 24 * 60 * 60 * 1000;
/** Read once, so a slow run compares the same second it served. */
const TEST_START = Date.now();
const secondsAgo = (days: number) => Math.floor((TEST_START - days * DAY) / 1000);

async function cancellationSetup() {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("../db/client");
  const { businesses, flags, settings } = await import("../db/schema");
  const { syncCancellations } = await import("./stripeCancellations");
  const { eq } = await import("drizzle-orm");
  const database = await db();
  let plans: object[] = [];
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: plans, has_more: false }), { status: 200 })) as typeof fetch;
  return {
    database,
    businesses,
    flags,
    settings,
    eq,
    async client(fields: Partial<typeof businesses.$inferInsert> = {}) {
      const [row] = await database
        .insert(businesses)
        .values({ slug: "fern", linkCode: "ferncode", businessName: "Fern Cafe", stage: "live", paidAt: new Date(Date.now() - 200 * DAY), launchedAt: new Date(Date.now() - 190 * DAY), stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1", ...fields })
        .returning();
      return row;
    },
    async sync(...served: object[]) {
      plans = served;
      await syncCancellations();
    },
    stored: async () => (await database.select().from(businesses))[0],
    cards: async () => (await database.select().from(flags)).map((card) => card.headline).sort(),
    async close() {
      globalThis.fetch = realFetch;
      await closeDatabase();
    },
  };
}

const running = (extra: object = {}) => ({ id: "sub_1", customer: "cus_1", created: secondsAgo(200), status: "active", cancel_at_period_end: false, cancel_at: null, canceled_at: null, ...extra });
const ended = (cancelledDaysAgo: number, extra: object = {}) => running({ status: "canceled", canceled_at: secondsAgo(cancelledDaysAgo), ended_at: secondsAgo(cancelledDaysAgo), ...extra });

test("the end date is stored, and one takedown card opens once the site may go offline", async () => {
  const world = await cancellationSetup();
  await world.client();

  await world.sync(ended(10));
  assert.equal((await world.stored()).planEndsAt?.getTime(), secondsAgo(10) * 1000);
  assert.deepEqual(await world.cards(), ["Fern Cafe cancelled their plan"]);

  await world.sync(ended(31));
  await world.database.update(world.flags).set({ status: "closed" });
  await world.sync(ended(31));
  assert.deepEqual(await world.cards(), ["Fern Cafe cancelled their plan", "Time to take Fern Cafe's site offline"]);
  await world.close();
});

test("storing the end date of an earlier cancellation raises no second cancellation card", async () => {
  const world = await cancellationSetup();
  await world.client({ cancelledAt: new Date(secondsAgo(5) * 1000) });

  await world.sync(ended(5));

  assert.ok((await world.stored()).planEndsAt);
  assert.deepEqual(await world.cards(), []);
  await world.close();
});

test("a plan Stripe ended for non-payment is named as such, with no promise of 30 days", async () => {
  const world = await cancellationSetup();
  await world.client();

  await world.sync(ended(1, { cancellation_details: { reason: "payment_failed" } }));

  const [card] = await world.database.select().from(world.flags);
  assert.equal(card.headline, "Fern Cafe's plan ended because payment failed");
  assert.equal(card.needs, "fix");
  assert.doesNotMatch(`${card.ask} ${card.details}`, /30 days/);
  await world.close();
});

test("a payment still missing after 14 days opens one more card", async () => {
  const world = await cancellationSetup();
  const client = await world.client();
  await world.sync(running({ status: "past_due" }));
  const [first] = await world.database.select().from(world.flags);
  assert.match(first.ask, /within 14 days/);

  await world.database.update(world.settings).set({ value: { [client.id]: new Date(Date.now() - 15 * DAY).toISOString() } }).where(world.eq(world.settings.key, "alert.past-due-since"));
  await world.sync(running({ status: "past_due" }));
  await world.database.update(world.flags).set({ status: "closed" });
  await world.sync(running({ status: "past_due" }));

  assert.equal((await world.cards()).filter((headline) => headline === "Fern Cafe still hasn't paid after 14 days").length, 1);
  await world.close();
});

test("a plan made by hand on the same customer replaces the ended one, and an older plan does not", async () => {
  const world = await cancellationSetup();
  await world.client({ previewUrl: "https://fern.example", ownerEmail: "owner@example.com" });
  const older = running({ id: "sub_0", created: secondsAgo(300) });

  await world.sync(ended(20), older);
  assert.equal((await world.stored()).stripeSubscriptionId, "sub_1");

  const byHand = running({ id: "sub_2", created: secondsAgo(1), items: { data: [{ price: { unit_amount: 5900, recurring: { interval: "month" } } }] } });
  await world.sync(ended(20), older, byHand);
  const back = await world.stored();
  assert.deepEqual([back.stripeSubscriptionId, back.plan, back.cancelledAt, back.planEndsAt], ["sub_2", "$59/month", null, null]);
  assert.ok((await world.cards()).includes("Fern Cafe signed up again"));

  await world.sync(ended(20), older, { ...byHand, status: "past_due" });
  assert.ok((await world.cards()).includes("Fern Cafe's payment didn't go through"));
  await world.close();
});

const byHandPlan = (id: string, extra: object = {}) => running({ id, created: secondsAgo(1), ...extra });

test("a newer plan set to end still replaces the ended one, with its own end date", async () => {
  const world = await cancellationSetup();
  await world.client();
  const endsAt = secondsAgo(-60);

  await world.sync(ended(20), byHandPlan("sub_2", { cancel_at: endsAt }));

  const back = await world.stored();
  assert.equal(back.stripeSubscriptionId, "sub_2");
  assert.equal(back.planEndsAt?.getTime(), endsAt * 1000);
  await world.close();
});

test("a plan for the customer's other business never replaces an ended one", async () => {
  const world = await cancellationSetup();
  await world.client();
  const other = await world.client({ slug: "moss", linkCode: "mosscode", businessName: "Moss Books", stripeSubscriptionId: "sub_other" });
  const tagged = byHandPlan("sub_tagged", { metadata: { lead_id: other.id } });

  await world.sync(ended(20), byHandPlan("sub_other"), tagged);

  const stored = await world.database.select().from(world.businesses).where(world.eq(world.businesses.slug, "fern"));
  assert.equal(stored[0].stripeSubscriptionId, "sub_1");
  assert.ok(!(await world.cards()).includes("Fern Cafe signed up again"));
  await world.close();
});
