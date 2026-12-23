/** The admin's search and the activity log's search, against an in-memory Postgres. */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("./db/client");
const { activity, businesses, inboundRequests } = await import("./db/schema");
const { searchSites } = await import("./search");
const { searchActivity } = await import("./overview");
const database = await db();

const [bakery] = await database.insert(businesses).values({ businessName: "Marigold Bakery", slug: "marigold", linkCode: "marigold", website: "https://marigold.example" }).returning();
const [asked] = await database.insert(inboundRequests).values({ source: "form", kind: "request", name: "Rosa", businessName: "Marigold Flowers", email: "rosa@flowers.example" }).returning();

test("search finds businesses first, then open mail from someone who is not one yet", async () => {
  const hits = await searchSites("marigold");
  assert.deepEqual(hits.map((hit) => [hit.name, hit.href]), [["Marigold Bakery", `/admin/business/${bakery.id}`], ["Marigold Flowers", `/admin/inbox?r=${asked.id}`]]);
  assert.equal(hits[1].label, "Inbox");
  assert.deepEqual(await searchSites("%%"), [], "a per cent sign stands for itself");
});

test("the activity search reaches the oldest entry, a founder's name and a literal per cent sign", async () => {
  const hour = (ago: number) => new Date(Date.now() - ago * 3_600_000);
  await database.insert(activity).values({ actor: "brendan@g.studio", action: "approved the preview", businessId: bakery.id, at: hour(1000) });
  await database.insert(activity).values(Array.from({ length: 320 }, (_, index) => ({ actor: "bot:runner", action: "built a preview", at: hour(index) })));
  await database.insert(activity).values({ actor: "bot:runner", action: "changed a setting", detail: "50% of sites", at: hour(900) });

  const all = await searchActivity();
  assert.deepEqual([all.total, all.rows.length], [322, 100]);
  assert.equal((await searchActivity({ page: 4 })).rows.at(-1)?.action, "approved the preview");
  for (const words of ["Brendan", "marigold", "APPROVED the"]) assert.deepEqual((await searchActivity({ words })).rows.map((row) => row.action), ["approved the preview"], words);
  assert.equal((await searchActivity({ words: "%" })).total, 1);
  assert.equal((await searchActivity({ words: "_" })).total, 0);
});
