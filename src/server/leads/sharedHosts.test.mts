import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
const { addLeadRows } = await import("./import");
const { queueSite } = await import("./queueSite");
const { upsertProspects, ProspectInput } = await import("../prospects");
const { db } = await import("../db/client");
const { prospects } = await import("../db/schema");
after(closeDatabase);

const row = (business_name: string, website: string) => ({ business_name, website });

test("two pages on one shared site are two businesses, and the same page is one", async () => {
  const first = await addLeadRows([row("Ana's", "https://sites.google.com/view/a"), row("Ben's", "https://sites.google.com/view/b")]);
  assert.deepEqual(first, { added: 2, skipped: 0 });
  assert.deepEqual(await addLeadRows([row("Ana's again", "http://sites.google.com/view/a/")]), { added: 0, skipped: 1 });
});

test("a Facebook page queued by address does not attach to another business's lead", async () => {
  await addLeadRows([row("Cara's", "https://facebook.com/caras")]);
  const queued = await queueSite({ website: "https://facebook.com/dans", requestedBy: "claude" });
  assert.equal(queued.createdLead, true);
  assert.equal((await queueSite({ website: "https://www.facebook.com/caras", requestedBy: "claude" })).lead.businessName, "Cara's");
});

test("an audited page on a shared site links only to the lead with that same address", async () => {
  const audit = (website: string) => ProspectInput.parse({ website, business_name: website });
  await addLeadRows([row("Eve's", "https://instagram.com/eves")]);
  await upsertProspects([audit("https://instagram.com/eves"), audit("https://instagram.com/finns")]);
  const stored = await (await db()).select({ key: prospects.key, businessId: prospects.businessId }).from(prospects);
  const linked = Object.fromEntries(stored.map((prospect) => [prospect.key, Boolean(prospect.businessId)]));
  assert.deepEqual(linked, { "site:instagram.com/eves": true, "site:instagram.com/finns": false });
});
