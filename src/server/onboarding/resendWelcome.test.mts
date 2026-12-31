/**
 * Sending the welcome email again after an account moves to another address.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

type Email = { to: string; body: string };
const delivered: Email[] = [];
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: "00000000-0000-4000-8000-000000000001", email: "hello@defect.tech" }],
    deliver: async (compose: (from: { email: string }) => Email) => {
      const email = compose({ email: "hello@defect.tech" });
      delivered.push(email);
      return { email: { ...email, from: { email: "hello@defect.tech" } }, mailbox: null, gmailId: `g${delivered.length}`, threadId: "t", headerMessageId: `<${delivered.length}>` };
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { asc, eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, messages } = await import("../db/schema");
const { resendWelcome, sendWelcome } = await import("./welcome");
const database = await db();

test("the welcome email goes again to the new address alone, and is logged under the founder", async () => {
  const [client] = await database.insert(businesses).values({ slug: "acme", linkCode: "acme1", businessName: "Acme", stage: "paid", email: "old@acme.example" }).returning();
  await sendWelcome(client, "old@acme.example");
  await sendWelcome(client, "old@acme.example");
  assert.equal(delivered.length, 1);

  await resendWelcome(client, "new@acme.example", "boris@defect.tech");
  assert.deepEqual(delivered.map((email) => email.to), ["old@acme.example", "new@acme.example"]);
  assert.equal(delivered[1].body, delivered[0].body);
  const rows = await database.select().from(messages).where(eq(messages.businessId, client.id)).orderBy(asc(messages.at));
  assert.deepEqual(rows.map((row) => [row.toAddress, row.sentBy]), [["old@acme.example", "stripe sync"], ["new@acme.example", "boris@defect.tech"]]);
});
