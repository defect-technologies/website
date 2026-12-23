/**
 * What happens to a person's email after it is stored: its sender check, its files and who hears about it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://defect.tech";
process.env.ADMIN_EMAILS = "founder@defect.tech";
process.env.BRAND_FILES_READ_WRITE_TOKEN = "vercel_blob_rw_store_secret";

let inbox: unknown[] = [];
mock.module("./gmail", {
  namedExports: {
    MailboxNeedsReconnect: class extends Error {},
    SendOutcomeUnknown: class extends Error {},
    mailSince: async (_mailbox: unknown, folder: string) => ({ emails: folder === "received" ? inbox : [], resumeFrom: null }),
    downloadAttachment: async () => Buffer.from("bytes"),
  },
});
let uploads: string[] = [];
// The server's files load packages through require, so the stand-in replaces that build of the package.
mock.module(pathToFileURL(createRequire(import.meta.url).resolve("@vercel/blob")).href, {
  namedExports: {
    put: async (path: string) => {
      uploads.push(path);
      return { url: `https://store.public.blob.vercel-storage.com/${path}` };
    },
    del: async () => {},
  },
});
let alerts: string[] = [];
mock.module("./outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: mailboxId, email: "hello@defect.tech", lastSyncedAt: null, lastSentSyncedAt: null }],
    coldMailboxes: async () => [],
    deliver: async (compose: (from: null) => { subject: string }) => {
      alerts.push(compose(null).subject);
      return {};
    },
    deliverExactly: async () => assert.fail("nothing is sent to owners"),
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { activity, botKeys, brandFiles, businesses, flags, inboundRequests, mailboxes, messages } = await import("../db/schema");
const { syncMail } = await import("./sync");
const { inboxWaiting, today } = await import("../today");
const database = await db();
const [{ id: mailboxId }] = await database.insert(mailboxes).values({ email: "hello@defect.tech", sealedRefreshToken: "x", connectedBy: "test" }).returning({ id: mailboxes.id });

const file = (name: string, type: string) => ({ name, type, size: 50_000, attachmentId: name });
let received = 0;
const email = (fields: Record<string, unknown> = {}) => {
  received += 1;
  return {
    gmailId: `m${received}`,
    threadId: `t${received}`,
    headerMessageId: `<m${received}@shop.example>`,
    from: "owner@shop.example",
    to: "hello@defect.tech",
    subject: "Photos",
    body: "",
    at: new Date(),
    folder: "",
    automatic: "",
    failedRecipient: "",
    senderCheck: "passed",
    attachments: [],
    ...fields,
  };
};

async function receive(...emails: unknown[]) {
  inbox = emails;
  await syncMail();
}

let made = 0;
beforeEach(async () => {
  await database.delete(flags);
  await database.delete(activity);
  await database.delete(inboundRequests);
  await database.delete(brandFiles);
  await database.delete(messages);
  await database.delete(businesses);
  await database.delete(botKeys);
  uploads = [];
  alerts = [];
});

async function lead(fields: Partial<typeof businesses.$inferInsert> = {}) {
  made += 1;
  const [row] = await database
    .insert(businesses)
    .values({ slug: `shop-${made}`, linkCode: `shop-${made}`, businessName: "Shop", email: "owner@shop.example", stage: "live", paidAt: new Date(), ...fields })
    .returning();
  return row;
}

const workingBot = () => database.insert(botKeys).values({ bot: "client_care", name: "care", keyHash: `h${made}`, stages: ["live"], createdBy: "test", lastHeartbeatAt: new Date() });
const cards = async () => (await database.select().from(flags)).map((card) => card.headline).sort();

test("a paying owner's emailed photo lands in brand files with nothing to click", async () => {
  await lead();
  await workingBot();
  const photo = email({ attachments: [file("shop front.png", "image/png")] });
  await receive(photo);
  await receive(photo);
  const saved = await database.select().from(brandFiles);
  assert.equal(saved.length, 1);
  const [message] = await database.select().from(messages);
  assert.deepEqual(message.attachments, [{ name: "shop front.png", type: "image/png", size: 50_000, savedUrl: saved[0].url }]);
  assert.equal(message.senderCheck, "passed");
  assert.deepEqual(await cards(), []);
});

test("a file the site can't use raises one card", async () => {
  await lead();
  await workingBot();
  await receive(email({ attachments: [file("a.heic", "image/heic"), file("b.pdf", "application/pdf")] }));
  assert.equal(uploads.length, 0);
  assert.deepEqual(await cards(), ["Shop emailed a file the site can't use yet"]);
});

test("a file from an unverified sender is never saved, and a founder hears of it", async () => {
  await lead();
  await workingBot();
  await receive(email({ senderCheck: "unverified", attachments: [file("a.png", "image/png")] }));
  assert.equal(uploads.length, 0);
  assert.equal((await cards()).length, 1);
});

test("a stranger's file, or a prospect's, is left in the email", async () => {
  const shop = await lead({ website: "https://shop.example" });
  await workingBot();
  await receive(email({ from: "staff@shop.example", attachments: [file("a.png", "image/png")] }));
  await database.delete(messages);
  await database.update(businesses).set({ stage: "replied", paidAt: null });
  await receive(email({ attachments: [file("a.png", "image/png")] }));
  assert.equal(uploads.length, 0);
  assert.equal((await database.select().from(messages)).filter((message) => message.businessId === shop.id).length, 1);
});

test("a reply no bot will answer emails the founders once", async () => {
  await lead({ founderAnswers: true });
  await workingBot();
  const reply = email({ body: "Are you there?" });
  await receive(reply);
  await receive(reply);
  assert.deepEqual(alerts, ["Needs you: Shop replied"]);
});

test("a bot with no key leaves the reply to the founders, a working bot keeps it", async () => {
  await lead({ stage: "sent", paidAt: null, firstSentAt: new Date() });
  await receive(email({ body: "Tell me more" }));
  assert.deepEqual(await cards(), ["Shop replied"]);
  await database.delete(flags);
  await database.delete(activity);
  await database.delete(messages);
  await database.delete(businesses);
  await lead();
  await workingBot();
  await receive(email({ body: "One more question" }));
  assert.deepEqual(await cards(), []);
});

test("mail to nobody we know keeps the names of its files", async () => {
  await receive(email({ from: "new@person.example", body: "See attached", attachments: [file("menu.pdf", "application/pdf")] }));
  const [request] = await database.select().from(inboundRequests);
  assert.deepEqual(request.attachments, [{ name: "menu.pdf", type: "application/pdf", size: 50_000 }]);
});

test("an owner nobody has answered in 16 hours shows in Inbox and on Today", async () => {
  const shop = await lead();
  await workingBot();
  await database.insert(messages).values({ businessId: shop.id, direction: "in", kind: "inbound", fromAddress: shop.email, toAddress: "hello@defect.tech", body: "Hello?", at: new Date(Date.now() - 17 * 3_600_000) });
  assert.equal(await inboxWaiting(), 1);
  const { rows } = await today();
  assert.deepEqual(rows.filter((row) => row.lane === "replies").map((row) => [row.label, row.count]), [["Answer owners", 1]]);
});
