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
class SendOutcomeUnknown extends Error {}
mock.module("../mail/gmail", { namedExports: { SendOutcomeUnknown, MailboxNeedsReconnect: class extends Error {}, mailSince: async () => ({ emails: [], resumeFrom: null }) } });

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
      return { mailbox, gmailId: `g${sent.length}`, threadId: "t", headerMessageId: "", email };
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { businesses, doNotContact, mailboxes, messages } = await import("../db/schema");
const { replyToLead } = await import("./reply");
const database = await db();
[{ id: cold }] = await database.insert(mailboxes).values({ email: "boris@send.example", sealedRefreshToken: "x", connectedBy: "test" }).returning({ id: mailboxes.id });
[{ id: hello }] = await database.insert(mailboxes).values({ email: "hello@defect.tech", sealedRefreshToken: "x", connectedBy: "test" }).returning({ id: mailboxes.id });

let made = 0;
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
  });
  return row;
}

beforeEach(() => {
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
  await assert.rejects(replyToLead(key("client_care", "live"), client.id, { body: "Done." }), { status: 409, message: /Do not send it again/ });
});
