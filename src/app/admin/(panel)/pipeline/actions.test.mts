import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../../../../server/emptyTestDatabase";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
mock.module("server-only", {});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: (url: string) => {
      throw new Error(`Redirected to ${url}`);
    },
  },
});
mock.module("../../../../server/auth/session", { namedExports: { requireFounder: async () => ({ email: "brendan@g.studio" }) } });

after(await startEmptyTestDatabase());
const { db } = await import("../../../../server/db/client");
const { businesses } = await import("../../../../server/db/schema");
const { needsNameConfirmation } = await import("../../../../server/outreach/compose");
const { confirmNameAction, passAction } = await import("./actions");
const database = await db();

async function lead(slug: string, stage: "preview_built" | "paid") {
  const [row] = await database.insert(businesses).values({ slug, linkCode: `${slug}-code`, businessName: "Acme Bakery", stage }).returning();
  return row;
}

const saved = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0];
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

test("passing from a lane closes the business and stays in the lane with its Undo", async () => {
  const { id } = await lead("lane", "preview_built");
  await assert.rejects(passAction(form({ id, at: "2" })), new RegExp(`Redirected to /admin/today/emails\\?at=2&passed=${id}`));
  assert.equal((await saved(id)).stage, "lost");
});

test("a paying client can't be passed on", async () => {
  const { id } = await lead("client", "paid");
  await passAction(form({ id, at: "1" }));
  assert.equal((await saved(id)).stage, "paid");
});

test("saying the name is right clears the name's blocker", async () => {
  const business = await lead("name", "preview_built");
  assert.equal(needsNameConfirmation(business, "first"), true);
  await confirmNameAction(form({ id: business.id }));
  assert.equal(needsNameConfirmation(await saved(business.id), "first"), false);
});
