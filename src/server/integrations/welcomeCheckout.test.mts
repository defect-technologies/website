/**
 * The welcome page's checkout: the right price, only for a lead that can pay, and one payment and welcome however often
 * it is seen.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { stripeStandIn } from "./stripeStandIn";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.STRIPE_API_KEY = "sk_test_stand_in";
process.env.SITE_URL = "https://defect.tech";
mock.module("server-only", { namedExports: {} });
let welcomes = 0;
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: "studio", email: "hello@defect.tech" }],
    deliver: async (build: (from: null) => unknown) => ({ mailbox: null, gmailId: `gmail-${++welcomes}`, threadId: "thread", headerMessageId: "<id>", email: build(null) }),
  },
});

const stripe = stripeStandIn();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => stripe.fetch(new URL(String(input)), init)) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, messages } = await import("../db/schema");
const { acceptTermsAction, startCheckoutAction } = await import("@/app/welcome/[code]/actions");
const { finishWelcomeCheckout, syncPayments } = await import("./stripe");
const { recordingChoice, saveRecordingChoice } = await import("../portal/recordingChoice");
const database = await db();

async function addLead(code: string, fields: Record<string, unknown> = {}) {
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: code, slug: code, linkCode: code, previewUrl: `https://${code}.vercel.app`, stage: "sent", ...fields } as never)
    .returning();
  return lead;
}

for (const arm of [59, 79]) {
  test(`the $${arm} arm pays the $${arm} price, tagged with the lead`, async () => {
    const lead = await addLead(`arm${arm}`, { priceArm: arm });
    await startCheckoutAction(lead.linkCode);
    const form = stripe.sent.at(-1)!;
    assert.deepEqual([form["line_items[0][price]"], form.client_reference_id], [`price_${arm}`, lead.id]);
  });
}

test("no checkout starts for an unknown code, a paid lead or a lead with no preview", async () => {
  await addLead("paid", { paidAt: new Date() });
  await addLead("unbuilt", { previewUrl: "" });
  for (const code of ["nobody", "paid", "unbuilt"]) await assert.rejects(startCheckoutAction(code), /can't start a checkout/);
});

test("the terms answer is kept on the lead's own checkout only", async () => {
  const lead = await addLead("terms", { priceArm: 59 });
  const other = await addLead("other", { priceArm: 59 });
  await startCheckoutAction(lead.linkCode);
  await assert.rejects(acceptTermsAction(other.linkCode, stripe.sessionId), /another business/);
  await acceptTermsAction(lead.linkCode, stripe.sessionId);
  assert.ok(stripe.session()!.metadata.terms_accepted_at);
});

test("the return page and the sync record one payment and one welcome", async () => {
  const lead = await addLead("once", { priceArm: 59 });
  await startCheckoutAction(lead.linkCode);
  stripe.completeCheckout("owner@once.example");
  welcomes = 0;
  assert.equal(await finishWelcomeCheckout(stripe.sessionId, lead), "complete");
  assert.equal((await syncPayments()).state, "ok");
  const sent = await database.select().from(messages).where(eq(messages.businessId, lead.id));
  assert.deepEqual([sent.length, welcomes], [1, 1]);
});

/** Pays for a new lead as this owner, with or without the box that names recording. */
async function payAs(owner: string, ticked: boolean) {
  const lead = await addLead(owner.split("@")[0], { priceArm: 59 });
  await startCheckoutAction(lead.linkCode);
  if (ticked) await acceptTermsAction(lead.linkCode, stripe.sessionId);
  stripe.completeCheckout(owner);
  await finishWelcomeCheckout(stripe.sessionId, lead);
  return recordingChoice(owner);
}

test("paying with the box ticked agrees to recording, and never undoes a no", async () => {
  assert.equal(await payAs("ticked@shop.example", true), "agreed");
  assert.equal(await payAs("earlier@shop.example", false), "unasked");
  await saveRecordingChoice("refused@shop.example", "declined");
  assert.equal(await payAs("refused@shop.example", true), "declined");
});
