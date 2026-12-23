/**
 * Which emails the admin sends on its own, and when.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/, with the Gmail send stood in for.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

process.env.TZ = "UTC";
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

mock.module("server-only", {});
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });

let sentTo: string[] = [];
async function recordDelivery(compose: (from: null) => { to: string; from: { email: string }; subject: string; body: string }) {
  const email = compose(null);
  if (failing.has(email.to)) throw new Error("Gmail refused it");
  sentTo.push(email.to);
  return { gmailId: `g-${sentTo.length}`, threadId: `t-${sentTo.length}`, headerMessageId: `<${sentTo.length}@x>`, mailbox: null, email };
}
mock.module("../mail/outbox", {
  namedExports: {
    deliver: recordDelivery,
    deliverCold: recordDelivery,
    coldMailboxes: async () => null,
    connectedMailboxes: async () => inboxes,
    sendingMailbox: async () => null,
    NoSendingInbox: class extends Error {},
  },
});

/** The connected inboxes, as the last sync left them. */
let inboxes: { lastError: string }[] = [];

/** What the sync before a run finds in Gmail. */
let arriving: () => Promise<unknown> = async () => {};
mock.module("../mail/sync", { namedExports: { BOT_READ_FRESH_MS: 1, syncMailIfStale: async () => arriving() } });
/** Businesses whose send fails. */
let failing = new Set<string>();

// Every preview here is up: the check before each email asks its address.
globalThis.fetch = (async () => new Response(null, { status: 200 })) as typeof fetch;

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const { sendNextApprovedEmail, withinSendingHours, AUTO_SENDER_EMAIL } = await import("./autoSend");
const { saveOutreachSettings } = await import("../settings");
const { DEFAULT_SETTINGS } = await import("@/lib/emailTemplate");

const { activity, businesses, flags, messages, previewReviews } = schema;
const settings = { ...DEFAULT_SETTINGS, mailingAddress: "1 Main St, Los Angeles, CA", senderName: "Brendan Giang", dailyLimit: 10, autoSend: true };

/** Tuesday, Nov 24, 2026, 10:30 AM in Los Angeles. */
const TUESDAY_MORNING = new Date("2026-11-24T18:30:00Z");

async function addLead(slug: string, email: string) {
  const [{ id }] = await database
    .insert(businesses)
    .values({ slug, linkCode: `code-${slug}`, businessName: `Marigold Bakery ${slug}`, nameConfirmedBy: "runner", email, previewUrl: `https://${slug}.preview.example`, priceArm: 59, problemSummary: "the site is slow", stage: "preview_built" })
    .returning({ id: businesses.id });
  return id;
}

const approve = (businessId: string, slug: string) =>
  database.insert(previewReviews).values({ businessId, previewUrl: `https://${slug}.preview.example`, verdict: "approved", reviewedBy: "brendan@g.studio" });

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
});
after(async () => {
  await pglite.close();
});

beforeEach(async () => {
  sentTo = [];
  failing = new Set();
  inboxes = [];
  arriving = async () => {};
  await database.delete(flags);
  await saveOutreachSettings(settings, "test");
  await database.delete(activity);
  await database.delete(messages);
  await database.delete(previewReviews);
  await database.delete(businesses);
});

describe("sending hours", () => {
  it("sends on a weekday morning in Los Angeles", () => assert.equal(withinSendingHours(TUESDAY_MORNING), true));
  it("waits through the night", () => assert.equal(withinSendingHours(new Date("2026-11-25T06:00:00Z")), false));
  it("waits through the weekend", () => assert.equal(withinSendingHours(new Date("2026-11-28T18:30:00Z")), false));
});

describe("sendNextApprovedEmail", () => {
  it("sends nothing while the switch is off", async () => {
    await saveOutreachSettings({ ...settings, autoSend: false }, "test");
    await approve(await addLead("shop", "owner@shop.example"), "shop");
    assert.ok("skipped" in (await sendNextApprovedEmail(TUESDAY_MORNING)));
    assert.deepEqual(sentTo, []);
  });

  it("emails only the preview a founder approved", async () => {
    await addLead("unseen", "owner@unseen.example");
    const approvedId = await addLead("liked", "owner@liked.example");
    await approve(approvedId, "liked");
    const outcome = await sendNextApprovedEmail(TUESDAY_MORNING);
    assert.ok("sent" in outcome);
    assert.deepEqual(sentTo, ["owner@liked.example"]);
    const [message] = await database.select().from(messages).where(eq(messages.businessId, approvedId));
    assert.equal(message.sentBy, AUTO_SENDER_EMAIL);
  });

  it("does not email an approval of an older preview", async () => {
    const id = await addLead("rebuilt", "owner@rebuilt.example");
    await database.insert(previewReviews).values({ businessId: id, previewUrl: "https://old.preview.example", verdict: "approved", reviewedBy: "brendan@g.studio" });
    await sendNextApprovedEmail(TUESDAY_MORNING);
    assert.deepEqual(sentTo, []);
  });

  it("sends one email a run and spaces the next one out", async () => {
    await approve(await addLead("one", "owner@one.example"), "one");
    await approve(await addLead("two", "owner@two.example"), "two");
    await sendNextApprovedEmail(TUESDAY_MORNING);
    await database.update(messages).set({ at: TUESDAY_MORNING });
    await sendNextApprovedEmail(new Date(TUESDAY_MORNING.getTime() + 5 * 60_000));
    assert.equal(sentTo.length, 1);
    await sendNextApprovedEmail(new Date(TUESDAY_MORNING.getTime() + 25 * 60_000));
    assert.equal(sentTo.length, 2);
  });
});

const minutesLater = (minutes: number) => new Date(TUESDAY_MORNING.getTime() + minutes * 60_000);

async function addSent(slug: string, fields: Partial<typeof businesses.$inferInsert> = {}) {
  const id = await addLead(slug, `owner@${slug}.example`);
  await database.update(businesses).set({ stage: "sent", firstSentAt: new Date(Date.now() - 30 * 86_400_000), ...fields }).where(eq(businesses.id, id));
  await database.insert(messages).values({ businessId: id, direction: "out", kind: "first", fromAddress: "cold@x.example", toAddress: `owner@${slug}.example`, body: "Hi", at: new Date(TUESDAY_MORNING.getTime() - 86_400_000) });
  return id;
}

describe("what holds an automatic email back", () => {
  it("waits while an inbox cannot be read, because a reply may be sitting in it", async () => {
    await approve(await addLead("shop", "owner@shop.example"), "shop");
    inboxes = [{ lastError: "" }, { lastError: "Google signed this inbox out." }];
    assert.deepEqual(await sendNextApprovedEmail(TUESDAY_MORNING), { skipped: "An inbox can't be read, so automatic sending waits." });
    assert.deepEqual(sentTo, []);
  });

  it("reports a failed run when three sends in a row fail, and not when one or two do", async () => {
    for (const slug of ["one", "two"]) {
      await approve(await addLead(slug, `owner@${slug}.example`), slug);
      failing.add(`owner@${slug}.example`);
    }
    assert.ok("skipped" in (await sendNextApprovedEmail(TUESDAY_MORNING)));
    await database.delete(activity);
    await approve(await addLead("three", "owner@three.example"), "three");
    failing.add("owner@three.example");
    assert.ok("failed" in (await sendNextApprovedEmail(TUESDAY_MORNING)));
  });

  it("sends no follow-up to an owner whose answer arrives with the sync before the run", async () => {
    const id = await addSent("answered");
    arriving = () => database.update(businesses).set({ stage: "replied", repliedAt: new Date() }).where(eq(businesses.id, id));
    await sendNextApprovedEmail(TUESDAY_MORNING);
    assert.deepEqual(sentTo, []);
  });

  it("never sends the cold opener to a business that already wrote", async () => {
    const id = await addLead("wrote", "owner@wrote.example");
    await approve(id, "wrote");
    await database.insert(messages).values({ businessId: id, direction: "in", kind: "inbound", fromAddress: "owner@wrote.example", toAddress: "x", body: "Hi" });
    await sendNextApprovedEmail(TUESDAY_MORNING);
    assert.deepEqual(sentTo, []);
  });

  it("passes over a lead that failed today, so it cannot hold the queue, and raises a card on the third failure", async () => {
    for (const slug of ["a", "b", "c", "good"]) await approve(await addLead(slug, `owner@${slug}.example`), slug);
    const order = ["a", "b", "c", "good"].map((slug, index) => database.update(businesses).set({ previewBuiltAt: new Date(2026, 0, index + 1) }).where(eq(businesses.slug, slug)));
    await Promise.all(order);
    failing = new Set(["owner@a.example", "owner@b.example", "owner@c.example"]);
    await sendNextApprovedEmail(TUESDAY_MORNING);
    await sendNextApprovedEmail(minutesLater(5));
    assert.deepEqual(sentTo, ["owner@good.example"]);
    assert.equal((await database.select().from(flags)).length, 0);
    const yesterday = new Date(TUESDAY_MORNING.getTime() - 25 * 3_600_000);
    for (const minutes of [60, 90]) {
      await database.update(activity).set({ at: yesterday });
      await database.update(messages).set({ at: yesterday });
      await sendNextApprovedEmail(minutesLater(minutes));
    }
    assert.equal((await database.select().from(flags)).length, 3);
  });

  it("pauses once enough first emails bounced, and not before", async () => {
    await approve(await addLead("next", "owner@next.example"), "next");
    for (const slug of ["x", "y"]) await addSent(slug, { bouncedEmail: `owner@${slug}.example`, followUpSentAt: new Date() });
    const soon = new Date("2026-12-22T18:30:00Z");
    await database.update(messages).set({ at: new Date(soon.getTime() - 86_400_000) });
    assert.ok("sent" in (await sendNextApprovedEmail(soon)));
    await addSent("z", { bouncedEmail: "owner@z.example", followUpSentAt: new Date() });
    await database.update(messages).set({ at: new Date(soon.getTime() - 86_400_000) });
    await approve(await addLead("later", "owner@later.example"), "later");
    const outcome = await sendNextApprovedEmail(soon);
    assert.match("skipped" in outcome ? outcome.skipped : "", /paused/);
  });
});
