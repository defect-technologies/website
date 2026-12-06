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
