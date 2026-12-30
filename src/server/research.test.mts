import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

test("a large search fills the leads to the limit, the rest wait as prospects, and the most outdated moves up when there is room", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("./db/client");
  const { businesses } = await import("./db/schema");
  const { ProspectInput, upsertProspects } = await import("./prospects");
  const { addLeadsFromProspects, LEADS_WAITING_AT_MOST, topUpLeads, updateResearchSettings } = await import("./research");
  const { eq } = await import("drizzle-orm");
  const database = await db();
  const found = Array.from({ length: LEADS_WAITING_AT_MOST + 20 }, (_, n) =>
    ProspectInput.parse({ business_name: `Business ${n}`, website: `https://business-${n}.example`, email: `owner@business-${n}.example`, outdated_score: n, lead_type: "email-ready" }),
  );
  const noEmail = ProspectInput.parse({ business_name: "No email", website: "https://no-email.example", outdated_score: 9999, lead_type: "outdated-no-email" });
  await upsertProspects([...found, noEmail]);

  assert.equal(await addLeadsFromProspects(found), 0, "nothing becomes a lead while the search is off");
  assert.deepEqual(await topUpLeads(), { added: 0 });

  await updateResearchSettings({ enabled: true }, "test");
  assert.equal(await addLeadsFromProspects([...found, noEmail]), LEADS_WAITING_AT_MOST);
  assert.deepEqual(await topUpLeads(), { added: 0 }, "no room yet");

  const leads = await database.select({ name: businesses.businessName }).from(businesses);
  assert.ok(!leads.some((lead) => lead.name === "Business 19"), "the least outdated wait");
  await database.update(businesses).set({ previewRequestedAt: new Date() }).where(eq(businesses.businessName, "Business 1000"));
  assert.deepEqual(await topUpLeads(), { added: 1 });
  const moved = await database.select({ id: businesses.id }).from(businesses).where(eq(businesses.businessName, "Business 19"));
  assert.equal(moved.length, 1, "the most outdated of those waiting moved up");
  await closeDatabase();
});

test("a prospect on the do-not-contact list takes no room from the next one", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("./db/client");
  const { businesses, doNotContact } = await import("./db/schema");
  const { addLeadRows } = await import("./leads/import");
  const { ProspectInput, upsertProspects } = await import("./prospects");
  const { LEADS_WAITING_AT_MOST, topUpLeads, updateResearchSettings } = await import("./research");
  const { like } = await import("drizzle-orm");
  const database = await db();
  await addLeadRows(Array.from({ length: LEADS_WAITING_AT_MOST - 1 }, (_, n) => ({ business_name: `Lead ${n}`, website: `https://lead-${n}.example`, email: `owner@lead-${n}.example` })));
  const prospect = (name: string, outdated_score: number) =>
    ProspectInput.parse({ business_name: `Prospect ${name}`, website: `https://${name}.example`, email: `owner@${name}.example`, outdated_score, lead_type: "email-ready" });
  await upsertProspects([prospect("blocked", 90), prospect("next", 80), prospect("last", 70)]);
  await database.insert(doNotContact).values({ domain: "blocked.example", reason: "asked" });
  await updateResearchSettings({ enabled: true }, "test");

  assert.deepEqual(await topUpLeads(), { added: 1 });
  const moved = await database.select({ name: businesses.businessName }).from(businesses).where(like(businesses.businessName, "Prospect %"));
  assert.deepEqual(moved, [{ name: "Prospect next" }]);
  await closeDatabase();
});
