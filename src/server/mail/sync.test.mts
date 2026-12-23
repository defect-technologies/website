/**
 * What the mail sync stores, and where it resumes, with Gmail stood in for.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

mock.module("server-only", {});
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });

type Batch = { emails: unknown[]; resumeFrom: Date | null };
let inboxBatch: Batch = { emails: [], resumeFrom: null };
let sentBatch: Batch = { emails: [], resumeFrom: null };
let inboxReads = 0;
let inboxFailure: Error | null = null;
class MailboxNeedsReconnect extends Error {}
class SendOutcomeUnknown extends Error {}
mock.module("./gmail", {
  namedExports: { MailboxNeedsReconnect, SendOutcomeUnknown, mailSince: async (_mailbox: unknown, folder: string) => {
      if (folder === "received") inboxReads += 1;
      if (folder === "received" && inboxFailure) throw inboxFailure;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return folder === "received" ? inboxBatch : sentBatch;
    },
  },
});

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const { syncMail, syncMailIfStale } = await import("./sync");

const { businesses, mailboxes, messages } = schema;
let mailboxId: string;
let businessId: string;

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
});
after(async () => {
  await pglite.close();
});

beforeEach(async () => {
  await database.delete(schema.flags);
  await database.delete(schema.inboundRequests);
  await database.delete(schema.activity);
  await database.delete(schema.doNotContact);
  await database.delete(messages);
  await database.delete(businesses);
  await database.delete(mailboxes);
  await database.delete(schema.settings);
  inboxBatch = { emails: [], resumeFrom: null };
  sentBatch = { emails: [], resumeFrom: null };
  inboxReads = 0;
  inboxFailure = null;
  [{ id: mailboxId }] = await database.insert(mailboxes).values({ email: "cold@example.com", sealedRefreshToken: "x", connectedBy: "test", isSender: true }).returning({ id: mailboxes.id });
  [{ id: businessId }] = await database
    .insert(businesses)
    .values({ slug: "shop", linkCode: "abc123", businessName: "Shop", email: "owner@shop.example", stage: "sent", firstSentAt: new Date() })
    .returning({ id: businesses.id });
});

const reply = (gmailId: string, body: string, at: Date) => ({
  gmailId,
  threadId: `thread-${gmailId}`,
  headerMessageId: `<${gmailId}@shop.example>`,
  from: "owner@shop.example",
  to: "cold@example.com",
  subject: "Re: hello",
  body,
  at,
  folder: "" as const,
  automatic: "" as const,
  failedRecipient: "",
  senderCheck: "passed" as const,
  attachments: [],
});

const savedMailbox = async () => (await database.select().from(mailboxes).where(eq(mailboxes.id, mailboxId)))[0];

describe("syncMail", () => {
  it("stores a reply and moves the lead to replied", async () => {
    inboxBatch = { emails: [reply("r1", "Looks great, how do I sign up?", new Date())], resumeFrom: null };
    const result = await syncMail();
    assert.equal(result.newMessages, 1);
    const [lead] = await database.select().from(businesses).where(eq(businesses.id, businessId));
    assert.equal(lead.stage, "replied");
  });

  it("opts the business out for good when the reply says no thanks, so a re-import or a sister location is blocked", async () => {
    await database.update(businesses).set({ email: "owner@shop.example", website: "https://shop.example", placeId: "place-1" }).where(eq(businesses.id, businessId));
    inboxBatch = { emails: [{ ...reply("r1", "No thanks, remove me.", new Date()), from: "dana@gmail.com" }], resumeFrom: null };
    await database.insert(messages).values({ businessId, direction: "out", kind: "first", threadId: "thread-r1", fromAddress: "cold@example.com", toAddress: "owner@shop.example", body: "Hi" });
    await syncMail();
    const [lead] = await database.select().from(businesses).where(eq(businesses.id, businessId));
    assert.equal(lead.stage, "opted_out");
    assert.ok(lead.repliedAt);
    const keys = (await database.select().from(schema.doNotContact)).map((row) => row.domain).sort();
    assert.deepEqual(keys, ["dana@gmail.com", "place:place-1", "shop.example"]);
  });

  it("keeps a paying client a client when they write unsubscribe", async () => {
    await database.update(businesses).set({ stage: "live", paidAt: new Date() }).where(eq(businesses.id, businessId));
    inboxBatch = { emails: [reply("r1", "Please unsubscribe me from the monthly report.", new Date())], resumeFrom: null };
    await syncMail();
    const [lead] = await database.select().from(businesses).where(eq(businesses.id, businessId));
    assert.equal(lead.stage, "live");
    assert.equal((await database.select().from(schema.doNotContact)).length, 0);
  });

  it("starts the next run where this run stopped when older mail is still unread", async () => {
    const resumeFrom = new Date("2026-01-01T12:00:00Z");
    inboxBatch = { emails: [reply("r1", "hello", new Date("2026-01-01T12:00:01Z"))], resumeFrom };
    sentBatch = { emails: [], resumeFrom: new Date("2026-01-01T11:00:00Z") };
    await syncMail();
    const mailbox = await savedMailbox();
    assert.equal(mailbox.lastSyncedAt?.getTime(), resumeFrom.getTime() + 10 * 60_000);
    assert.equal(mailbox.lastSentSyncedAt?.getTime(), new Date("2026-01-01T11:00:00Z").getTime() + 10 * 60_000);
  });

  it("moves to the time of the run once everything is read", async () => {
    const before = Date.now();
    await syncMail();
    const mailbox = await savedMailbox();
    assert.ok((mailbox.lastSyncedAt?.getTime() ?? 0) >= before - 1000);
  });

  it("reads Gmail once when two bots ask for fresh mail at the same time", async () => {
    await Promise.all([syncMailIfStale(0), syncMailIfStale(0)]);
    assert.equal(inboxReads, 1);
  });

  it("leaves the read to another server that is already syncing", async () => {
    await database.insert(schema.settings).values({ key: "sync.mail.running", value: Date.now() });
    await syncMailIfStale(0);
    assert.equal(inboxReads, 0);
  });

  it("takes over from a server whose sync stopped long ago", async () => {
    await database.insert(schema.settings).values({ key: "sync.mail.running", value: Date.now() - 60 * 60 * 1000 });
    await syncMailIfStale(0);
    assert.equal(inboxReads, 1);
  });

  it("lets the next bot read start once a sync has finished", async () => {
    await syncMailIfStale(0);
    await syncMailIfStale(0);
    assert.equal(inboxReads, 2);
  });
});

const savedLead = async () => (await database.select().from(businesses).where(eq(businesses.id, businessId)))[0];
const storedMessages = () => database.select().from(messages);
const openCards = () => database.select().from(schema.flags);
const blockedKeys = async () => (await database.select().from(schema.doNotContact)).map((row) => row.domain).sort();
const setLead = (fields: Partial<typeof businesses.$inferInsert>) => database.update(businesses).set(fields).where(eq(businesses.id, businessId));
const receive = async (email: Record<string, unknown>) => {
  inboxBatch = { emails: [email], resumeFrom: null };
  return syncMail();
};
const ourFirstEmail = () =>
  database.insert(messages).values({ businessId, direction: "out", kind: "first", threadId: "thread-b1", fromAddress: "cold@example.com", toAddress: "owner@shop.example", body: "Hi" });

describe("automatic mail", () => {
  it("marks the address a delivery failure was about and never counts it as a reply", async () => {
    await ourFirstEmail();
    await receive({ ...reply("b1", "Address not found.", new Date()), from: "mailer-daemon@googlemail.com", automatic: "bounce" });
    const lead = await savedLead();
    assert.equal(lead.stage, "sent");
    assert.equal(lead.repliedAt, null);
    assert.equal(lead.bouncedEmail, "owner@shop.example");
    assert.equal((await openCards()).length, 1);
    assert.equal((await storedMessages()).find((message) => message.direction === "in")?.kind, "automatic");
  });

  it("does not opt anyone out for the word unsubscribe in an automatic reply", async () => {
    await receive({ ...reply("a1", "Unsubscribe", new Date()), subject: "Automatic reply: hello", automatic: "auto" });
    assert.equal((await savedLead()).stage, "sent");
    assert.deepEqual(await blockedKeys(), []);
  });
});

describe("mail from any stage", () => {
  for (const stage of ["lost", "preview_built", "new", "opted_out"] as const) {
    it(`keeps a ${stage} lead's email and asks a founder to read it`, async () => {
      await setLead({ stage, firstSentAt: null });
      await receive(reply("s1", "Are you still doing websites?", new Date()));
      assert.equal((await storedMessages()).length, 1);
      assert.equal((await savedLead()).stage, stage);
      assert.equal((await savedLead()).repliedAt, null);
      assert.deepEqual((await openCards()).map((card) => card.topic), ["client-waiting"]);
      assert.equal((await database.select().from(schema.inboundRequests)).length, 0);
    });
  }

  it("opts out a lost lead who writes stop", async () => {
    await setLead({ stage: "lost" });
    await receive(reply("s1", "STOP", new Date()));
    assert.equal((await savedLead()).stage, "opted_out");
    assert.equal((await openCards()).length, 0);
  });

  it("asks a founder about an unclear no instead of opting the lead out", async () => {
    await receive(reply("s1", "I am not interested in the blue, can you make it green?", new Date()));
    assert.equal((await savedLead()).stage, "replied");
    assert.deepEqual(await blockedKeys(), []);
    assert.match((await openCards())[0].headline, /asking us to stop/);
    assert.equal((await openCards())[0].topic, "stop-request");
  });

  it("stops a client's monthly report when they ask to unsubscribe", async () => {
    await setLead({ stage: "live", paidAt: new Date() });
    await receive(reply("s1", "Please unsubscribe me from the monthly report.", new Date()));
    assert.ok((await savedLead()).reportStoppedAt);
    assert.equal((await savedLead()).stage, "live");
    assert.equal((await openCards()).length, 1);
  });

  it("keeps an email sent from Gmail to a new lead", async () => {
    await setLead({ stage: "new", firstSentAt: null });
    sentBatch = { emails: [{ ...reply("o1", "Hello there", new Date()), from: "cold@example.com", to: "owner@shop.example" }], resumeFrom: null };
    await syncMail();
    assert.equal((await storedMessages())[0].direction, "out");
  });

  it("counts a first email Gmail never confirmed once it shows up in Sent", async () => {
    await setLead({ stage: "preview_built" });
    sentBatch = { emails: [{ ...reply("o1", "Hello there", new Date()), from: "cold@example.com", to: "owner@shop.example" }], resumeFrom: null };
    await syncMail();
    assert.equal((await savedLead()).stage, "sent");
    assert.equal((await storedMessages())[0].kind, "first");
    assert.equal((await savedLead()).threadId, "thread-o1");
  });

  it("leaves a stranger's spam alone", async () => {
    await database.update(mailboxes).set({ email: "hello@defect.tech" });
    await receive({ ...reply("sp1", "Buy now", new Date()), from: "spam@junk.example", folder: "spam" });
    assert.equal((await database.select().from(schema.inboundRequests)).length, 0);
  });

  it("does not match a sender to a lead whose website is a page on a shared site", async () => {
    await setLead({ website: "https://facebook.com/shop", email: "shop@gmail.com" });
    await receive({ ...reply("f1", "Hello", new Date()), from: "someone@facebook.com" });
    assert.equal((await storedMessages()).length, 0);
  });

  it("does not file a stranger under another lead at the same mail provider", async () => {
    await setLead({ email: "acmebakery@pacbell.net" });
    await receive({ ...reply("p1", "Hello", new Date()), from: "stranger@pacbell.net" });
    assert.equal((await storedMessages()).length, 0);
  });

  it("matches a colleague at the lead's own website", async () => {
    await setLead({ website: "https://shop.example" });
    await receive({ ...reply("c1", "Hello", new Date()), from: "dana@shop.example" });
    assert.equal((await storedMessages()).length, 1);
  });

  it("blocks only the address when someone at a shared provider opts out", async () => {
    await setLead({ email: "shop@cox.net" });
    await receive({ ...reply("x1", "stop", new Date()), from: "shop@cox.net" });
    assert.deepEqual(await blockedKeys(), ["shop@cox.net"]);
  });
});

describe("a message that cannot be saved", () => {
  it("lets the next one through, keeps the cursor at the failed one and reports it", async () => {
    const at = new Date(Date.now() - 60_000);
    inboxBatch = { emails: [{ ...reply("bad", "Hello", at), at, subject: null }, reply("good", "Hello again", new Date())], resumeFrom: null };
    const result = await syncMail();
    assert.equal(result.newMessages, 1);
    assert.match(result.errors[0], /Could not save an email from owner@shop.example/);
    assert.equal((await savedMailbox()).lastSyncedAt?.getTime(), at.getTime() - 1000 + 10 * 60_000);
  });

  it("is read again, and its opt-out is applied once", async () => {
    await database.execute(sql`create function fail_once() returns trigger language plpgsql as $$ begin raise exception 'database hiccup'; end $$`);
    await database.execute(sql`create trigger hiccup before update on businesses for each row execute function fail_once()`);
    const stop = reply("h1", "Please stop emailing me", new Date());
    await receive(stop);
    await database.execute(sql`drop trigger hiccup on businesses`);
    assert.equal((await storedMessages()).length, 0);
    await receive(stop);
    await receive(stop);
    assert.equal((await savedLead()).stage, "opted_out");
    assert.equal((await storedMessages()).length, 1);
  });
});

describe("an inbox that has to be reconnected", () => {
  const cards = async () => database.select().from(schema.flags);

  it("raises one urgent card over two runs, closes it once the inbox syncs, and raises it again at the next break", async () => {
    inboxFailure = new MailboxNeedsReconnect("Google signed this inbox out.");
    await syncMail();
    await syncMail();
    const [first, ...others] = await cards();
    let card = first;
    assert.equal(others.length, 0);
    assert.equal(card.headline, "cold@example.com stopped syncing");
    assert.equal(card.priority, "urgent");
    assert.equal(card.reports, 1);
    inboxFailure = null;
    await syncMail();
    [card] = await cards();
    assert.equal(card.status, "closed");
    inboxFailure = new MailboxNeedsReconnect("Google signed this inbox out.");
    await syncMail();
    assert.equal((await cards()).filter((each) => each.status === "open").length, 1);
  });

  it("closes the card after a reconnect in Settings, so the next break is announced again", async () => {
    inboxFailure = new MailboxNeedsReconnect("Google signed this inbox out.");
    await syncMail();
    inboxFailure = null;
    await database.update(mailboxes).set({ lastError: "" }).where(eq(mailboxes.id, mailboxId));
    await syncMail();
    assert.deepEqual((await cards()).map((card) => card.status), ["closed"]);
    inboxFailure = new MailboxNeedsReconnect("Google signed this inbox out.");
    await syncMail();
    assert.deepEqual((await cards()).map((card) => card.status).sort(), ["closed", "open"]);
  });

  it("raises no card for a passing fault", async () => {
    inboxFailure = new Error("Gmail answered 503");
    await syncMail();
    assert.deepEqual(await cards(), []);
  });
});
