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
