import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

test("a corrected name reaches the prospect and its lead at any stage before the first email, and never an emailed lead", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("./db/client");
  const { businesses, prospects } = await import("./db/schema");
  const { ProspectInput, upsertProspects, renameProspects } = await import("./prospects");
  const { eq } = await import("drizzle-orm");
  const database = await db();
  const stamp = Date.now();
  const site = (n: number) => `https://rename-test-${stamp}-${n}.example`;
  await upsertProspects([1, 2].map((n) => ProspectInput.parse({ place_id: `rename-${stamp}-${n}`, business_name: "Los Angeles, CA", website: site(n) })));
  const rows = await database.select().from(prospects).where(eq(prospects.businessName, "Los Angeles, CA"));
  const [fresh, contacted] = [rows.find((r) => r.website === site(1))!, rows.find((r) => r.website === site(2))!];
  for (const [row, stage, firstSentAt] of [[fresh, "preview_built", null], [contacted, "sent", new Date()]] as const) {
    const [lead] = await database.insert(businesses).values({ businessName: "Los Angeles, CA", nameConfirmedBy: "runner", slug: `rename-${stamp}-${stage}`, linkCode: `rename-${stamp}-${stage}`, website: row.website, stage, firstSentAt } as never).returning({ id: businesses.id });
    await database.update(prospects).set({ businessId: lead.id }).where(eq(prospects.id, row.id));
  }
  const result = await renameProspects([{ id: fresh.id, businessName: "Styling Studio" }, { id: contacted.id, businessName: "Secret Tattoo Art" }]);
  assert.equal(result.prospects, 2);
  assert.equal(result.leads, 1);
  const leads = await database.select({ name: businesses.businessName, confirmedBy: businesses.nameConfirmedBy }).from(businesses).where(eq(businesses.slug, `rename-${stamp}-preview_built`));
  assert.equal(leads[0].name, "Styling Studio");
  assert.equal(leads[0].confirmedBy, "");
  const sent = await database.select({ name: businesses.businessName }).from(businesses).where(eq(businesses.slug, `rename-${stamp}-sent`));
  assert.equal(sent[0].name, "Los Angeles, CA");
  // A name a person wrote outranks the lead finder's next guess.
  await database.update(businesses).set({ businessName: "Styling Studio LA", nameConfirmedBy: "one@example.com" }).where(eq(businesses.slug, `rename-${stamp}-preview_built`));
  assert.equal((await renameProspects([{ id: fresh.id, businessName: "Styling" }])).leads, 0);
  await closeDatabase();
});
