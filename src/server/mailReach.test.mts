/**
 * What an opt-out, an unconfirmed send and a card about mail reach across the admin.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

let deliveries = 0;
class SendOutcomeUnknown extends Error {}
mock.module("./mail/gmail", { namedExports: { SendOutcomeUnknown, MailboxNeedsReconnect: class extends Error {}, mailSince: async () => ({ emails: [], resumeFrom: null }) } });
mock.module("./mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: "hello", email: "hello@defect.tech" }],
    deliver: async () => {
      deliveries += 1;
      throw new SendOutcomeUnknown("Gmail did not answer.");
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { db } = await import("./db/client");
const { businesses, doNotContact, inboundRequests, messages, prospects } = await import("./db/schema");
const { contactKeys, isSharedMailDomain, leadsByDomain, matchDomainOf } = await import("./leads/contactKeys");
const { ProspectInput, suppressProspect, upsertProspects } = await import("./prospects");
const { sendWelcome } = await import("./onboarding/welcome");
const { closeRequest, inboundById } = await import("./inbound/requests");
const { waitsForFounder } = await import("./inbox");
const { BOT_TRANSITIONS, canMove } = await import("@/lib/bots");
const database = await db();

const prospect = (fields: object) => ProspectInput.parse(fields);
const keys = async () => (await database.select().from(doNotContact)).map((row) => row.domain).sort();

test("a lead is matched only by its own website's domain, and not one that two leads claim", () => {
  const lead = (website: string) => ({ website, email: "owner@mail.example", ownerEmail: "" });
  assert.equal(matchDomainOf(lead("https://www.acme.com")), "acme.com");
  assert.equal(matchDomainOf(lead("https://acme.wixsite.com/shop")), null);
  assert.equal(matchDomainOf(lead("")), null);
  assert.equal(leadsByDomain([lead("acme.com"), lead("acme.com")]).size, 0);
  assert.ok(isSharedMailDomain("socal.rr.com") && isSharedMailDomain("neo.rr.com"));
  assert.deepEqual(contactKeys({ email: "a@pacbell.net" }), ["a@pacbell.net"]);
});

test("the Outreach bot can opt out a new or lost lead", () => {
  assert.ok(canMove("outreach", "new", "opted_out") && canMove("outreach", "lost", "opted_out"));
  assert.deepEqual(BOT_TRANSITIONS.outreach.lost, ["opted_out"]);
});

test("a business that opted out is not stored again by the lead finder", async () => {
  await database.insert(doNotContact).values([{ domain: "gone.example", reason: "asked" }, { domain: "x@gmail.com", reason: "asked" }]);
  const result = await upsertProspects([
    prospect({ place_id: "p1", website: "https://gone.example" }),
    prospect({ place_id: "p2", website: "https://stays.example", email: "a@stays.example", emails: ["a@stays.example", "x@gmail.com"] }),
  ]);
  assert.equal(result.skipped, 1);
  const rows = await database.select().from(prospects);
  assert.deepEqual(rows.map((row) => row.emails), [["a@stays.example"]]);
});

test("a deleted prospect is blocked, and stays away", async () => {
  await database.delete(doNotContact);
  await database.delete(prospects);
  const input = prospect({ place_id: "p3", website: "https://bye.example", email: "hi@bye.example" });
  await upsertProspects([input]);
  const [row] = await database.select().from(prospects);
  await suppressProspect(row.id);
  assert.deepEqual(await keys(), ["bye.example", "place:p3"]);
  assert.equal((await upsertProspects([input])).saved, 0);
});

test("a welcome email Gmail never confirmed is not sent a second time", async () => {
  const [lead] = await database.insert(businesses).values({ slug: "w", linkCode: "welcome1", businessName: "Acme", stage: "paid" }).returning();
  await assert.rejects(sendWelcome(lead, "owner@acme.example"), SendOutcomeUnknown);
  await sendWelcome(lead, "owner@acme.example");
  assert.equal(deliveries, 1);
  const [message] = await database.select().from(messages).where(eq(messages.businessId, lead.id));
  assert.equal(message.sentBy, "not confirmed");
});

test("an unconfirmed answer to a request leaves it dealt with, so nobody sends it twice", async () => {
  const [request] = await database.insert(inboundRequests).values({ source: "email", email: "a@b.example", kind: "founder" }).returning();
  await assert.rejects(closeRequest(request.id, "Hello", "boris@defect.tech"), SendOutcomeUnknown);
  assert.equal((await inboundById(request.id))?.status, "answered");
});

test("a business waits for a founder when a card says its mail needs one", () => {
  const row = (cause: string, topics: string[]) => ({ place: { cause }, flags: topics.map((topic) => ({ flag: { topic } })) }) as never;
  assert.equal(waitsForFounder(row("closed_lost", ["client-waiting"])), true);
  assert.equal(waitsForFounder(row("closed_lost", ["billing"])), false);
});
