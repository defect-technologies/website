/**
 * Recording what Stripe says clients paid: the sync, its recovery of half-finished payments, and the calls' time limit.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/, with Stripe and the mailbox stubbed.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

process.env.STRIPE_API_KEY = "sk_test_stand_in";
mock.module("server-only", {});

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const realSites = await import("../sites/clientSites");
let portalFailure: Error | null = null;
mock.module("../sites/clientSites", {
  namedExports: {
    ...realSites,
    openPortal: (...args: Parameters<typeof realSites.openPortal>) => {
      if (portalFailure) throw portalFailure;
      return realSites.openPortal(...args);
    },
  },
});

let welcomeFailure: Error | null = null;
let welcomesSent = 0;
let delivered: { to: string; body: string }[] = [];
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: "studio", email: "hello@defect.tech" }],
    deliver: async (build: (from: null) => { to: string; body: string; from: { email: string } }) => {
      if (welcomeFailure) throw welcomeFailure;
      welcomesSent += 1;
      delivered.push(build(null));
      return { mailbox: null, gmailId: `gmail-${welcomesSent}`, threadId: "thread", headerMessageId: "<id>", email: build(null) };
    },
  },
});

const { syncPayments, billingPortalLink, finishWelcomeCheckout, paidWith, recordEarlierPayment, stripeSummary } = await import("./stripe");
const { flagUnpaidCheckout } = await import("../alerts/money");

const HOUR = 60 * 60;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const realFetch = globalThis.fetch;
let stripeRequests: { url: URL; signal: AbortSignal | null | undefined }[] = [];
type Checkout = { id: string; created: number; reference: string; completed?: number; extra?: Record<string, unknown> };
let checkoutPages: Checkout[][] = [];

function session({ id, created, reference, completed, extra }: Checkout) {
  return {
    id,
    created,
    status: "complete",
    client_reference_id: reference,
    customer: "cus_1",
    subscription: completed ? { id: "sub_1", created: completed } : "sub_1",
    amount_total: 5900,
    customer_details: { email: "owner@example.com" },
    ...extra,
  };
}

function stripeStandIn(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(String(input));
  stripeRequests.push({ url, signal: init?.signal });
  const one = checkoutPages.flat().find((checkout) => url.pathname === `/v1/checkout/sessions/${checkout.id}`);
  if (one) return Promise.resolve(new Response(JSON.stringify(session(one)), { status: 200 }));
  const after = url.searchParams.get("starting_after");
  const pageIndex = after ? checkoutPages.findIndex((page) => page.some((checkout) => checkout.id === after)) + 1 : 0;
  const page = checkoutPages[pageIndex] ?? [];
  const body = { data: page.map(session), has_more: pageIndex < checkoutPages.length - 1 };
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

let counter = 0;
async function addLead(fields: Partial<typeof schema.businesses.$inferInsert> = {}) {
  counter += 1;
  const [row] = await database
    .insert(schema.businesses)
    .values({ slug: `lead-${counter}`, linkCode: `code${counter}`, businessName: `Lead ${counter}`, email: `lead${counter}@example.com`, previewUrl: `https://lead-${counter}.example.com`, stage: "sent", ...fields })
    .returning();
  return row!;
}

const leadNow = (id: string) => database.select().from(schema.businesses).where(eq(schema.businesses.id, id)).then((rows) => rows[0]!);
const portalsOf = (id: string) => database.select().from(schema.clientSites).where(eq(schema.clientSites.businessId, id));
const welcomesOf = (id: string) => database.select().from(schema.messages).where(eq(schema.messages.businessId, id));
const flagsRaised = () => database.select().from(schema.flags).where(eq(schema.flags.priority, "urgent"));
const flagsOn = (id: string) => database.select().from(schema.flags).where(eq(schema.flags.businessId, id));
const longAgo = () => new Date(Date.now() - 60 * 60 * 1000);

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
  globalThis.fetch = stripeStandIn as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await pglite.close();
});

beforeEach(async () => {
  stripeRequests = [];
  checkoutPages = [];
  portalFailure = null;
  welcomeFailure = null;
  welcomesSent = 0;
  delivered = [];
  delete process.env.ADMIN_EMAILS;
  await database.delete(schema.activity);
  await database.delete(schema.flags);
  await database.delete(schema.messages);
  await database.delete(schema.clientSites);
  await database.delete(schema.settings);
  await database.delete(schema.businesses);
});

describe("syncPayments", () => {
  it("records a payment and opens the client's portal, stage and welcome email once", async () => {
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];

    await syncPayments();
    await syncPayments();

    const paid = await leadNow(lead.id);
    assert.ok(paid.paidAt);
    assert.equal(paid.stage, "paid");
    assert.equal((await portalsOf(lead.id)).length, 1);
    assert.equal((await welcomesOf(lead.id)).length, 1);
  });

  it("puts the plan's price, its monthly renewal and how to cancel in the welcome email", async () => {
    const lead = await addLead({ priceArm: 79 });
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];

    await syncPayments();

    const [welcome] = await welcomesOf(lead.id);
    assert.match(welcome.body, /\$79 a month and renews every month until you cancel/);
    assert.match(welcome.body, /cancel online anytime from Billing in your portal: \S+\/portal\/billing/);
  });

  it("reads every page of completed checkouts before moving on", async () => {
    const first = await addLead();
    const second = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: first.id }], [{ id: "cs_2", created: nowSeconds(), reference: second.id }]];

    await syncPayments();

    assert.ok((await leadNow(first.id)).paidAt);
    assert.ok((await leadNow(second.id)).paidAt);
  });

  it("looks back past the last sync, because Stripe filters by when a checkout opened and not when it was paid", async () => {
    const lastSync = nowSeconds() - 2 * HOUR;
    await database.insert(schema.settings).values({ key: "sync.stripe", value: lastSync });
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_late", created: lastSync - 3 * HOUR, reference: lead.id }]];

    await syncPayments();

    const listing = stripeRequests.find((request) => request.url.pathname === "/v1/checkout/sessions");
    assert.ok(Number(listing?.url.searchParams.get("created[gte]")) <= lastSync - 3 * HOUR);
  });

  it("gives every Stripe call a time limit", async () => {
    checkoutPages = [[]];
    await syncPayments();
    assert.ok(stripeRequests.length > 0);
    assert.ok(stripeRequests.every((request) => request.signal));
  });

  it("goes on to the next checkout when one of them fails", async () => {
    const broken = await addLead();
    const fine = await addLead();
    checkoutPages = [[
      { id: "cs_broken", created: nowSeconds(), reference: broken.id },
      { id: "cs_fine", created: nowSeconds(), reference: fine.id },
    ]];
    const realUpdate = database.update.bind(database);
    let failures = 0;
    (database as { update: unknown }).update = (table: unknown) => {
      if (table === schema.businesses && failures === 0) {
        failures += 1;
        throw new Error("claim failed");
      }
      return realUpdate(table as typeof schema.businesses);
    };
    try {
      await syncPayments();
    } finally {
      (database as { update: unknown }).update = realUpdate;
    }
    assert.ok((await leadNow(fine.id)).paidAt);
  });
});

describe("telling the founders about money", () => {
  it("marks the payment at the moment Stripe completed the checkout, not when it opened", async () => {
    const lead = await addLead();
    const opened = nowSeconds() - 3 * HOUR;
    const completed = nowSeconds() - HOUR;
    checkoutPages = [[{ id: "cs_1", created: opened, reference: lead.id, completed }]];

    await syncPayments();

    assert.equal((await leadNow(lead.id)).paidAt?.getTime(), completed * 1000);
    const listing = stripeRequests.find((request) => request.url.pathname === "/v1/checkout/sessions");
    assert.equal(listing?.url.searchParams.get("expand[]"), "data.subscription");
  });

  it("opens a card for every payment", async () => {
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];

    await syncPayments();

    const [card] = await flagsOn(lead.id);
    assert.equal(card.topic, "billing");
    assert.match(card.headline, /signed up at \$59\/month/);
  });

  it("flags a client who paid more than two business days ago and isn't live, once", async () => {
    const late = await addLead({ paidAt: new Date(Date.now() - 6 * 24 * HOUR * 1000), stage: "paid", updatedAt: longAgo() });
    const onTime = await addLead({ paidAt: new Date(Date.now() - 2 * HOUR * 1000), stage: "paid", updatedAt: longAgo() });
    checkoutPages = [[]];

    await syncPayments();
    await database.update(schema.flags).set({ status: "closed" });
    await syncPayments();

    const cards = await flagsOn(late.id);
    assert.equal(cards.filter((card) => /isn't live yet/.test(card.headline)).length, 1);
    assert.equal((await flagsOn(onTime.id)).filter((card) => /isn't live yet/.test(card.headline)).length, 0);
  });
});

const subscribed = (extra: Record<string, unknown> = {}) => ({
  id: "sub_1",
  created: nowSeconds(),
  status: "active",
  customer: "cus_1",
  items: { data: [{ price: { unit_amount: 5900, recurring: { interval: "month" } }, quantity: 1 }] },
  metadata: {},
  ...extra,
});
const checkout = (id: string, reference: string, extra: Record<string, unknown> = {}): Checkout => ({ id, created: nowSeconds(), reference, extra });
const allCards = () => database.select().from(schema.flags);
const cursor = () => database.select().from(schema.settings).where(eq(schema.settings.key, "sync.stripe")).then((rows) => rows[0]?.value as number);

describe("one payment per client", () => {
  it("records an earlier completed checkout before another one starts", async () => {
    const lead = await addLead();
    assert.equal(await recordEarlierPayment(lead), false);

    checkoutPages = [[checkout("cs_1", lead.id)]];
    assert.equal(await recordEarlierPayment(lead), true);
    assert.ok((await leadNow(lead.id)).paidAt);
  });

  it("doesn't count a one-time payment or one still on its way as an earlier checkout", async () => {
    const lead = await addLead();
    checkoutPages = [[checkout("cs_buyout", lead.id, { subscription: null }), checkout("cs_slow", lead.id, { payment_status: "unpaid" })]];
    assert.equal(await recordEarlierPayment(lead), false);
    assert.equal((await leadNow(lead.id)).paidAt, null);
  });

  it("answers unknown when Stripe can't be read, and invalid for another business's checkout", async () => {
    const lead = await addLead();
    const other = await addLead();
    checkoutPages = [[checkout("cs_1", other.id), checkout("cs_slow", lead.id, { payment_status: "unpaid" })]];
    assert.equal(await finishWelcomeCheckout("cs_1", lead), "invalid");
    assert.equal(await finishWelcomeCheckout("nonsense", lead), "invalid");
    assert.equal(await finishWelcomeCheckout("cs_slow", lead), "unknown");

    globalThis.fetch = (async () => Promise.reject(new Error("offline"))) as typeof fetch;
    try {
      assert.equal(await finishWelcomeCheckout("cs_1", lead), "unknown");
    } finally {
      globalThis.fetch = stripeStandIn as typeof fetch;
    }
  });

  it("leaves an unpaid checkout unpaid and raises one card", async () => {
    const lead = await addLead();
    checkoutPages = [[checkout("cs_1", lead.id, { payment_status: "unpaid" })]];
    await syncPayments();
    await syncPayments();

    assert.equal((await leadNow(lead.id)).paidAt, null);
    assert.deepEqual((await flagsOn(lead.id)).map((card) => card.headline), ["Lead " + counter + "'s payment hasn't arrived yet"]);
  });

  it("raises a card for each payment that matches no client, and none for a one-time payment", async () => {
    const stranger = { customer_details: { email: "nobody@example.com" } };
    checkoutPages = [[checkout("cs_a", "", stranger), checkout("cs_b", "", stranger), checkout("cs_c", "", { ...stranger, subscription: null })]];
    await syncPayments();
    await syncPayments();

    const cards = await allCards();
    assert.deepEqual(cards.map((card) => card.headline), Array(2).fill("A payment came in that matches no client"));
    assert.equal(new Set(cards.map((card) => card.link)).size, 2);
  });

  it("flags a second plan bought through a payment link", async () => {
    const lead = await addLead({ paidAt: new Date(), stage: "live", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1" });
    checkoutPages = [[checkout("cs_link", lead.id, { customer: "cus_link", subscription: subscribed({ id: "sub_2", customer: "cus_link" }) })]];
    await syncPayments();
    await syncPayments();

    const cards = (await flagsOn(lead.id)).filter((card) => /two plans/.test(card.headline));
    assert.equal(cards.length, 1);
    assert.equal(cards[0].priority, "urgent");
  });

  it("records the plan's list price, not what a promo code left to pay", async () => {
    const lead = await addLead();
    checkoutPages = [[checkout("cs_1", lead.id, { amount_total: 2950, subscription: subscribed() })]];
    await syncPayments();
    assert.equal((await leadNow(lead.id)).plan, "$59/month");
  });

  it("reads a checkout again, and says so once, when recording it failed", async () => {
    const lead = await addLead();
    const opened = nowSeconds() - 2 * HOUR;
    checkoutPages = [[{ id: "cs_1", created: opened, reference: lead.id }]];
    const realUpdate = database.update.bind(database);
    (database as { update: unknown }).update = (table: unknown) => {
      if (table === schema.businesses) throw new Error("claim failed");
      return realUpdate(table as typeof schema.businesses);
    };
    try {
      await syncPayments();
      await syncPayments();
    } finally {
      (database as { update: unknown }).update = realUpdate;
    }
    assert.equal(await cursor(), opened);
    assert.equal((await allCards()).filter((card) => card.headline === "A payment couldn't be recorded").length, 1);
  });

  it("emails the founders when urgent news joins a card that was already urgent", async () => {
    process.env.ADMIN_EMAILS = "founder@example.com";
    const lead = await addLead();
    await flagUnpaidCheckout("cs_1", lead);
    await flagUnpaidCheckout("cs_2", lead);

    assert.equal((await flagsOn(lead.id)).length, 1);
    assert.equal(delivered.length, 2);
  });
});

describe("a payment from a lead set aside", () => {
  it("brings a lost or opted-out lead to Paid, and leaves a cancelled one", async () => {
    const lost = await addLead({ stage: "lost" });
    const optedOut = await addLead({ stage: "opted_out" });
    const cancelled = await addLead({ stage: "lost", cancelledAt: new Date() });
    checkoutPages = [[checkout("cs_1", lost.id), checkout("cs_2", optedOut.id), checkout("cs_3", cancelled.id)]];
    await syncPayments();

    assert.equal((await leadNow(lost.id)).stage, "paid");
    assert.equal((await leadNow(optedOut.id)).stage, "paid");
    assert.equal((await leadNow(cancelled.id)).stage, "lost");
    const [card] = await flagsOn(optedOut.id);
    assert.match(card.headline, /paid after opting out/);
    assert.equal(card.needs, "fix");
  });
});

describe("what the founders and the client hear afterwards", () => {
  it("emails the founders once while a follow-up step keeps failing", async () => {
    process.env.ADMIN_EMAILS = "founder@example.com";
    const lead = await addLead();
    checkoutPages = [[checkout("cs_1", lead.id)]];
    portalFailure = new Error("database blip");
    const founderEmails = () => delivered.filter((email) => email.to.includes("founder@example.com")).length;

    await syncPayments();
    const afterFirst = founderEmails();
    await database.update(schema.businesses).set({ updatedAt: longAgo() }).where(eq(schema.businesses.id, lead.id));
    await syncPayments();

    assert.equal(afterFirst, 2);
    assert.equal(founderEmails(), afterFirst);
  });

  it("leaves a client who opts out after paying opted out", async () => {
    const lead = await addLead();
    checkoutPages = [[checkout("cs_1", lead.id)]];
    await syncPayments();
    await database.update(schema.businesses).set({ stage: "opted_out", updatedAt: longAgo() }).where(eq(schema.businesses.id, lead.id));
    await database.delete(schema.messages);
    await syncPayments();

    assert.equal((await leadNow(lead.id)).stage, "opted_out");
  });

  it("tells the founders that a cancelled client paid again, not that they have two plans", async () => {
    const lead = await addLead({ paidAt: new Date(), cancelledAt: new Date(), stage: "live", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1" });
    checkoutPages = [[checkout("cs_link", lead.id, { customer: "cus_link", subscription: subscribed({ id: "sub_2", customer: "cus_link" }) })]];
    await syncPayments();

    const headlines = (await flagsOn(lead.id)).map((card) => card.headline);
    assert.ok(headlines.some((headline) => /paid again after cancelling/.test(headline)));
    assert.ok(headlines.every((headline) => !/two plans/.test(headline)));
  });
});

describe("monthly income", () => {
  it("takes discounts off and counts past the first page", async () => {
    const plan = (id: string, discount: number) => ({
      id,
      items: { data: [{ price: { unit_amount: 5900, recurring: { interval: "month" } } }] },
      latest_invoice: { subtotal: 5900, total_discount_amounts: discount ? [{ amount: discount }] : [] },
    });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const second = new URL(String(input)).searchParams.has("starting_after");
      return new Response(JSON.stringify({ data: [second ? plan("sub_2", 0) : plan("sub_1", 5900)], has_more: !second }), { status: 200 });
    }) as typeof fetch;
    try {
      assert.deepEqual(await stripeSummary(), { state: "ok", data: { active: 2, monthlyRevenue: 59, yearly: 0 } });
    } finally {
      globalThis.fetch = stripeStandIn as typeof fetch;
    }
  });
});

describe("recovering half-finished payments", () => {
  it("opens the portal on a later sync after the step failed", async () => {
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];
    portalFailure = new Error("database blip");

    await syncPayments();
    assert.equal((await portalsOf(lead.id)).length, 0);
    assert.equal((await flagsRaised()).length, 1);

    portalFailure = null;
    await database.update(schema.businesses).set({ updatedAt: longAgo() }).where(eq(schema.businesses.id, lead.id));
    await syncPayments();

    const recovered = await leadNow(lead.id);
    assert.equal(recovered.stage, "paid");
    assert.equal((await portalsOf(lead.id)).length, 1);
    assert.equal((await welcomesOf(lead.id)).length, 1);
  });

  it("sends the welcome email on a later sync after it failed, and raises a flag meanwhile", async () => {
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];
    welcomeFailure = new Error("hello@defect.tech isn't connected");

    await syncPayments();
    assert.equal((await welcomesOf(lead.id)).length, 0);
    assert.equal((await flagsRaised()).length, 1);

    welcomeFailure = null;
    await database.update(schema.businesses).set({ updatedAt: longAgo() }).where(eq(schema.businesses.id, lead.id));
    await syncPayments();
    await syncPayments();

    assert.equal((await welcomesOf(lead.id)).length, 1);
  });

  it("leaves a fully set up client alone", async () => {
    const lead = await addLead();
    checkoutPages = [[{ id: "cs_1", created: nowSeconds(), reference: lead.id }]];
    await syncPayments();
    await database.update(schema.businesses).set({ updatedAt: longAgo() }).where(eq(schema.businesses.id, lead.id));
    await syncPayments();

    assert.equal(welcomesSent, 1);
    assert.equal((await portalsOf(lead.id)).length, 1);
  });

  it("leaves a client who paid long ago without a welcome email alone", async () => {
    const old = await addLead({ paidAt: new Date(Date.now() - 90 * 24 * HOUR * 1000), stage: "live", updatedAt: longAgo() });
    checkoutPages = [[]];

    await syncPayments();

    assert.equal(welcomesSent, 0);
    assert.equal((await portalsOf(old.id)).length, 0);
  });

  it("leaves a client whose payment is being recorded right now alone", async () => {
    const justPaid = await addLead({ paidAt: new Date(), stage: "sent" });
    checkoutPages = [[]];

    await syncPayments();

    assert.equal(welcomesSent, 0);
    assert.equal((await portalsOf(justPaid.id)).length, 0);
  });
});

describe("Stripe POST requests", () => {
  const portalStandIn = (posts: Headers[]) => (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === "POST") {
      posts.push(new Headers(init.headers));
      return Promise.resolve(new Response(JSON.stringify({ url: "https://billing.example.com/session" }), { status: 200 }));
    }
    const body = url.pathname.endsWith("/billing_portal/configurations") ? { data: [{ id: "bpc_1", is_default: true }] } : { data: [] };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };

  async function postedKeys(calls: [string, string][]) {
    const posts: Headers[] = [];
    globalThis.fetch = portalStandIn(posts) as typeof fetch;
    mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 10, 12, 12, 0, 5) });
    try {
      for (const [customer, returnUrl] of calls) await billingPortalLink(customer, returnUrl);
    } finally {
      mock.timers.reset();
      globalThis.fetch = stripeStandIn as typeof fetch;
    }
    return posts.map((headers) => headers.get("Idempotency-Key"));
  }

  it("carries an idempotency key, the same for the same request repeated", async () => {
    const [first, second] = await postedKeys([["cus_1", "https://defect.tech/a"], ["cus_1", "https://defect.tech/a"]]);
    assert.ok(first);
    assert.equal(first, second);
  });

  it("carries a different key for a different request", async () => {
    const [first, second, third] = await postedKeys([["cus_1", "https://defect.tech/a"], ["cus_2", "https://defect.tech/a"], ["cus_1", "https://defect.tech/b"]]);
    assert.notEqual(first, second);
    assert.notEqual(first, third);
  });
});

const endedDaysAgo = (days: number) => new Date(Date.now() - days * 24 * HOUR * 1000);

async function addEndedClient(fields: Partial<typeof schema.businesses.$inferInsert> = {}) {
  const lead = await addLead({
    stage: "live",
    paidAt: endedDaysAgo(400),
    launchedAt: endedDaysAgo(390),
    ownerEmail: "owner@example.com",
    cancelledAt: endedDaysAgo(40),
    planEndsAt: endedDaysAgo(10),
    ...fields,
  });
  await database.update(schema.businesses).set({ stripeSubscriptionId: `sub_old_${lead.id}`, stripeCustomerId: "cus_old" }).where(eq(schema.businesses.id, lead.id));
  await database.insert(schema.messages).values({ businessId: lead.id, direction: "out", kind: "welcome", fromAddress: "hello@defect.tech", toAddress: "owner@example.com", subject: "Welcome", body: "Hi", at: endedDaysAgo(400) });
  return leadNow(lead.id);
}

const newPlan = (reference: string, extra: Record<string, unknown> = {}) =>
  checkout("cs_back", reference, { customer: "cus_new", subscription: subscribed({ id: "sub_3", customer: "cus_new" }), ...extra });

describe("a client who comes back after their plan ended", () => {
  it("replaces the ended plan, keeps the first payment's date and welcomes them once with one card", async () => {
    const client = await addEndedClient();
    checkoutPages = [[newPlan(client.id)]];

    await syncPayments();
    await syncPayments();

    const back = await leadNow(client.id);
    assert.deepEqual([back.stripeSubscriptionId, back.stripeCustomerId, back.cancelledAt, back.planEndsAt], ["sub_3", "cus_new", null, null]);
    assert.equal(back.paidAt?.getTime(), client.paidAt?.getTime());
    assert.equal(delivered.length, 1);
    assert.match(delivered[0].body, /renews every month/);
    assert.deepEqual((await flagsOn(client.id)).map((card) => card.headline), [`${client.businessName} signed up again`]);
    assert.equal((await portalsOf(client.id)).length, 1);
  });

  it("is recorded as soon as they come back from the checkout", async () => {
    const client = await addEndedClient();
    checkoutPages = [[newPlan(client.id)]];

    assert.equal(await finishWelcomeCheckout("cs_back", client), "complete");
    assert.equal((await leadNow(client.id)).stripeSubscriptionId, "sub_3");
  });

  it("leaves the account with its owner when another address pays, and names that address to the founders", async () => {
    const client = await addEndedClient();
    await realSites.addClientSite({ slug: client.slug, ownerEmail: "owner@example.com", url: client.previewUrl, businessId: client.id, createdBy: "test" });
    checkoutPages = [[newPlan(client.id, { customer_details: { email: "Other@Example.com" } })]];

    await syncPayments();

    assert.equal((await realSites.clientSite(client.slug))?.ownerEmail, "owner@example.com");
    assert.equal((await leadNow(client.id)).ownerEmail, "owner@example.com");
    assert.deepEqual(delivered.map((email) => email.to), ["owner@example.com"]);
    const [card] = await flagsOn(client.id);
    assert.match(card.details, /other@example\.com.*owner@example\.com/);
  });

  it("shows the sign-in address back only to a checkout paid with it", async () => {
    const client = await addEndedClient();
    checkoutPages = [[newPlan(client.id, { customer_details: { email: "Other@Example.com" } })]];

    assert.equal(await paidWith("cs_back", "owner@example.com"), false);
    assert.equal(await paidWith("cs_back", "other@example.com"), true);
  });

  it("gives the account to the payer only when it has no owner yet", async () => {
    const client = await addEndedClient({ ownerEmail: "" });
    checkoutPages = [[newPlan(client.id, { customer_details: { email: "first@example.com" } })]];

    await syncPayments();

    assert.equal((await leadNow(client.id)).ownerEmail, "first@example.com");
    assert.equal((await realSites.clientSite(client.slug))?.ownerEmail, "first@example.com");
  });

  it("isn't held up by the checkout that started the ended plan", async () => {
    const client = await addEndedClient();
    const old = subscribed({ id: client.stripeSubscriptionId, status: "canceled", customer: "cus_old" });
    checkoutPages = [[checkout("cs_first", client.id, { customer: "cus_old", subscription: old })]];

    assert.equal(await recordEarlierPayment(client), false);
    assert.equal(await finishWelcomeCheckout("cs_first", client), "expired");
    assert.equal((await leadNow(client.id)).stripeSubscriptionId, client.stripeSubscriptionId);
  });

  it("sends a client whose plan ended no follow-ups", async () => {
    const client = await addEndedClient({ paidAt: endedDaysAgo(3), updatedAt: longAgo() });
    await database.update(schema.businesses).set({ updatedAt: longAgo() }).where(eq(schema.businesses.id, client.id));
    checkoutPages = [[]];

    await syncPayments();

    assert.equal((await portalsOf(client.id)).length, 0);
  });
});
