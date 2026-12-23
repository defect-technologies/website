/**
 * Where a bot's reply goes from, and who it may not go to.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://defect.tech";

type Sent = { from: string; threadId?: string | null; to: string };
let sent: Sent[] = [];
let unanswered = false;
let delivered = 0;
class SendOutcomeUnknown extends Error {}
mock.module("../mail/gmail", { namedExports: { SendOutcomeUnknown, MailboxNeedsReconnect: class extends Error {}, mailSince: async () => ({ emails: [], resumeFrom: null }), downloadAttachment: async () => Buffer.from("") } });
let billingUrl = "";
mock.module("../integrations/stripe", { namedExports: { billingPortalLink: async () => billingUrl } });

let cold = "";
let hello = "";
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [
      { id: cold, email: "boris@send.example" },
      { id: hello, email: "hello@defect.tech" },
    ],
    deliver: async () => assert.fail("a bot reply names its inbox"),
    deliverExactly: async (compose: (from: { email: string }) => { to: string; from: { email: string }; threadId?: string | null }, mailbox: { id: string; email: string }) => {
      if (unanswered) throw new SendOutcomeUnknown("no answer");
      const email = compose(mailbox);
      sent.push({ from: mailbox.email, threadId: email.threadId, to: email.to });
      return { mailbox, gmailId: `g${++delivered}`, threadId: "t", headerMessageId: "", email };
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { eq } = await import("drizzle-orm");
const { businesses, doNotContact, flags, mailboxes, messages } = await import("../db/schema");
const { replyToLead } = await import("./reply");
const { replyToInbound } = await import("./inbound");
const { checkLinks } = await import("./replyLinks");
const { billingLink } = await import("./sites");
const { signSiteToken } = await import("../sites/siteKeys");
const { previewLink, welcomeLink, callLink } = await import("../outreach/compose");
const { updateOutreachSettings } = await import("../settings");
const { inboundRequests } = await import("../db/schema");
const database = await db();
[{ id: cold }] = await database.insert(mailboxes).values({ email: "boris@send.example", sealedRefreshToken: "x", connectedBy: "test" }).returning({ id: mailboxes.id });
[{ id: hello }] = await database.insert(mailboxes).values({ email: "hello@defect.tech", sealedRefreshToken: "x", connectedBy: "test" }).returning({ id: mailboxes.id });

let made = 0;
await updateOutreachSettings({ mailingAddress: "1 Main St, Los Angeles, CA 90001" }, "test");
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";

async function lead(fields: Partial<typeof businesses.$inferInsert>) {
  made += 1;
  const [row] = await database
    .insert(businesses)
    .values({ slug: `lead-${made}`, linkCode: `code-${made}`, businessName: "Acme", mailboxId: cold, email: "owner@acme.example", ...fields })
    .returning();
  await database.insert(messages).values({
    businessId: row.id,
    mailboxId: cold,
    direction: "in",
    kind: "inbound",
    threadId: `cold-thread-${made}`,
    fromAddress: "owner@acme.example",
    toAddress: "boris@send.example",
    subject: "Hours",
    body: "Can you change our hours?",
    at: new Date(Date.now() - 60_000),
  });
  return row;
}

beforeEach(async () => {
  await database.delete(doNotContact);
  sent = [];
  unanswered = false;
});

const key = (bot: string, stage: string) => ({ bot, stages: [stage] }) as never;

test("a client's mail that arrived in the cold inbox is answered from hello@, outside the cold thread", async () => {
  const client = await lead({ stage: "live", paidAt: new Date() });
  await replyToLead(key("client_care", "live"), client.id, { body: "Done." });
  assert.deepEqual(sent, [{ from: "hello@defect.tech", threadId: null, to: "owner@acme.example" }]);
});

test("an address that opted out on another record gets nothing", async () => {
  const prospect = await lead({ stage: "replied" });
  await database.insert(doNotContact).values({ domain: "acme.example", reason: "asked on their other record" });
  await assert.rejects(replyToLead(key("outreach", "replied"), prospect.id, { body: "Hello" }), { status: 409 });
  assert.equal(sent.length, 0);
});

test("a send Gmail never confirmed tells the bot not to send it again", async () => {
  unanswered = true;
  const client = await lead({ stage: "live", paidAt: new Date() });
  await assert.rejects(replyToLead(key("client_care", "live"), client.id, { body: "Done." }), { status: 502, message: /Don't send it again/ });
  unanswered = false;
  await assert.rejects(replyToLead(key("client_care", "live"), client.id, { body: "Done." }), { status: 409, message: /being sent/ });
  assert.equal(sent.length, 0);
});

const client = (fields: Partial<typeof businesses.$inferInsert> = {}) => lead({ stage: "live", paidAt: new Date(), ...fields });
const prospect = (fields: Partial<typeof businesses.$inferInsert> = {}) => lead({ stage: "replied", priceArm: 59, ...fields });
const answer = (row: { id: string }, body: string, bot = "client_care", stage = "live") => replyToLead(key(bot, stage), row.id, { body });
const pitch = (row: { id: string }, body: string) => answer(row, body, "outreach", "replied");
const linked = (row: Awaited<ReturnType<typeof lead>> | null, body: string, to = "owner@acme.example") => checkLinks(body, { lead: row, to });

test("a link that didn't come from the admin is refused", async () => {
  const shop = await client({ website: "https://acme.example" });
  const refused = [
    "Pay at https://buy.stripe.com/x",
    "Sign in at https://evil.example/login",
    "Sign in at evil-site.com/login.",
    "See www.evil.example",
    "Or evil-site.io",
    "See evil-site.Com/login",
    "Pay at buy-now.Shop/x?id=1",
    "Or evil-site.Com today.",
    "See great.It/login",
    "Go to https://defect.tech@evil.com/p",
    "https://google.com/search?q=acme",
    "https://defect.tech/welcome/someone-elses-code",
    "https://defect.tech/p/someone-elses-code",
  ];
  for (const body of refused) await assert.rejects(linked(shop, body), { status: 422, message: /may not send/ }, body);
  await assert.rejects(answer(shop, "Sign in at https://evil.example/login"), { status: 422 });
  assert.equal(sent.length, 0);
});

test("the lead's own links pass, and ordinary writing is not read as a link", async () => {
  const shop = await client({ website: "https://acme.example", siteUrl: "https://acme.example", launchDomain: "acmebakery.example" });
  const body = [previewLink(shop), welcomeLink(shop), callLink(), "https://www.acme.example/menu", "acmebakery.example", "https://godaddy.com/help", "hello@defect.tech", "It works great.It is done, i.e. finished at 9 a.m. for $1.50."];
  await linked(shop, body.join("\n"));
});

test("a Facebook page on file allows that page alone, and DNS help is for clients only", async () => {
  const shop = await prospect({ website: "https://facebook.com/acmebakery" });
  await linked(shop, "Your page https://www.facebook.com/acmebakery/about");
  await assert.rejects(linked(shop, "https://facebook.com/someoneelse"), { status: 422 });
  await assert.rejects(linked(shop, "https://godaddy.com/help"), { status: 422 });
});

test("a billing page the admin made for this lead goes to its owner alone", async () => {
  billingUrl = "https://billing.stripe.com/p/session/test_abc_";
  const shop = await client({ stripeCustomerId: "cus_1" });
  await assert.rejects(linked(shop, billingUrl), { status: 422 });
  await billingLink(key("client_care", "live"), shop.id);
  await linked(shop, `Update your card here: ${billingUrl}.`);
  await linked(shop, "https://billing.stripe.com/p/login/abc");
  await assert.rejects(linked(shop, billingUrl, "other@acme.example"), { status: 422 });
  await assert.rejects(linked(null, billingUrl), { status: 422 });
});

test("only the owner's own review link for this site may carry a token", async () => {
  const shop = await client();
  const reviewUrl = async (slug: string, subject = "owner@acme.example") => `https://defect.tech/review/${slug}?token=${await signSiteToken({ slug, type: "review", subject, lifetime: "1d" })}`;
  await linked(shop, await reviewUrl(shop.slug));
  const other = await client();
  await assert.rejects(linked(shop, await reviewUrl(other.slug)), { status: 422 });
  await assert.rejects(linked(shop, await reviewUrl(shop.slug, "other@acme.example")), { status: 422 });
  await assert.rejects(linked(shop, (await reviewUrl(shop.slug)).replace("defect.tech", "evil.example")), { status: 422 });
  await assert.rejects(linked(shop, "https://defect.tech/review/x?token=abc"), { status: 422 });
});

test("an email to someone who is no business yet may link only our own pages", async () => {
  const [request] = await database.insert(inboundRequests).values({ source: "email", kind: "bot", email: "who@else.example" }).returning();
  await assert.rejects(replyToInbound(key("client_care", "live"), request.id, { body: "See https://acme.example" }), { status: 422 });
  await assert.rejects(replyToInbound(key("client_care", "live"), request.id, { body: "https://defect.tech/welcome/code-1" }), { status: 422 });
  await linked(null, "See https://defect.tech/portal");
});

const askStop = (shop: { id: string }) =>
  database.insert(flags).values({ bot: "overseer", businessId: shop.id, headline: "Is Acme asking us to stop?", needs: "fix", topic: "stop-request", priority: "urgent", details: "" } as never).returning();

test("a prospect who may have asked us to stop hears nothing until a founder settles the card", async () => {
  const shop = await prospect();
  const [card] = await askStop(shop);
  await assert.rejects(pitch(shop, "Good to hear from you."), { status: 409, message: /asked us to stop/ });
  assert.equal(sent.length, 0);
  await database.update(flags).set({ status: "closed" }).where(eq(flags.id, card.id));
  await pitch(shop, "Good to hear from you.");
  assert.equal(sent.length, 1);
});

test("a bot's answer to a client leaves the card about what they want stopped open", async () => {
  const shop = await client();
  await askStop(shop);
  await answer(shop, "Your hours are updated.");
  const cards = await database.query.flags.findMany({ where: (flag, { eq }) => eq(flag.businessId, shop.id) });
  assert.deepEqual(cards.map((card) => card.status), ["open"]);
});

test("a prospect is quoted their own price, and a client's prices are left alone", async () => {
  const shop = await prospect();
  await assert.rejects(pitch(shop, "It is $49 a month."), { status: 422, message: /\$59 a month/ });
  await assert.rejects(pitch(shop, "It is $588 per year."), { status: 422 });
  await pitch(shop, "It is $59 a month, $708 a year. Usually $79/mo.");
  await answer(await client(), "Haircuts are now $30 a month.");
  assert.equal(sent.length, 2);
});

test("the same email goes once, also when two posts arrive together", async () => {
  const shop = await client();
  await answer(shop, "Your hours are updated.");
  await assert.rejects(answer(shop, "Your  hours are UPDATED."), { status: 409, message: "You already sent this." });
  const other = await client();
  const results = await Promise.allSettled([answer(other, "Done."), answer(other, "Done.")]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(sent.length, 2);
});

test("an email found only in Sent is not sent a second time", async () => {
  const shop = await client({ website: "https://acme.example" });
  await database.insert(messages).values({ businessId: shop.id, direction: "out", kind: "reply", sentBy: "gmail", fromAddress: "hello@defect.tech", toAddress: "owner@acme.example", subject: "Re: Hours", body: "Your menu (https://acme.example/menu) is updated.", at: new Date() });
  await assert.rejects(answer(shop, "Your [menu](https://acme.example/menu) is updated."), { status: 409, message: "You already sent this." });
  assert.equal(sent.length, 0);
});

test("a fourth email with no answer is refused and raises one card, and an auto-reply doesn't reset the count", async () => {
  const shop = await prospect();
  for (const body of ["One.", "Two.", "Three."]) await pitch(shop, body);
  await database.insert(messages).values({ businessId: shop.id, direction: "in", kind: "automatic", fromAddress: "owner@acme.example", toAddress: "boris@send.example", body: "Away" });
  await assert.rejects(pitch(shop, "Four."), { status: 429 });
  await assert.rejects(pitch(shop, "Five."), { status: 429 });
  assert.equal(sent.length, 3);
  const cards = await database.query.flags.findMany({ where: (flag, { eq }) => eq(flag.businessId, shop.id) });
  assert.deepEqual(cards.map((card) => [card.headline, card.topic]), [["Acme reached the daily email limit", "email-quality"]]);
});

test("a client gets no more than ten emails a day", async () => {
  const shop = await client();
  for (let n = 1; n <= 10; n += 1) await answer(shop, `Change ${n} is in.`);
  await assert.rejects(answer(shop, "One more."), { status: 429 });
  assert.equal(sent.length, 10);
});
