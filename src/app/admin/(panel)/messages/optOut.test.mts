/**
 * "Mark opted out" ends sales email to a prospect. For a client it stops only the monthly report, as their own
 * "unsubscribe" does.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "@/server/emptyTestDatabase";

mock.module("server-only", {});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module(new URL("../../../../server/auth/session.ts", import.meta.url).href, { namedExports: { requireFounder: async () => ({ email: "founder@defect.tech" }) } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

after(await startEmptyTestDatabase());
const { db } = await import("@/server/db/client");
const { businesses, doNotContact } = await import("@/server/db/schema");
const { optOutAction } = await import("./actions");
const database = await db();

async function markOptedOut(slug: string, fields: Partial<typeof businesses.$inferInsert>) {
  const [business] = await database.insert(businesses).values({ businessName: slug, slug, linkCode: slug, email: `${slug}@example.com`, ...fields } as never).returning();
  await optOutAction(business.id);
  return (await database.select().from(businesses).where(eq(businesses.id, business.id)))[0];
}

test("a client stays a client and only their monthly report stops", async () => {
  const client = await markOptedOut("bakery", { stage: "live", paidAt: new Date() });
  assert.equal(client.stage, "live");
  assert.ok(client.reportStoppedAt);
  assert.deepEqual(await database.select().from(doNotContact), []);
});

test("a prospect is opted out", async () => {
  assert.equal((await markOptedOut("florist", { stage: "replied" })).stage, "opted_out");
  assert.notEqual((await database.select().from(doNotContact)).length, 0);
});
