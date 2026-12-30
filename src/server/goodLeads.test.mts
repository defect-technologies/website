/**
 * Which searched businesses count as good leads, and that each count is the length of the list it opens.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { db } = await import("./db/client");
const { businesses, doNotContact, prospects } = await import("./db/schema");
const { goodLeadCounts, ProspectInput, searchProspects, upsertProspects } = await import("./prospects");
const { addLeadRows } = await import("./leads/import");
const database = await db();

beforeEach(async () => {
  await database.delete(prospects);
  await database.delete(businesses);
  await database.delete(doNotContact);
});

type Filters = Parameters<typeof searchProspects>[0];
const NO_FILTERS: Filters = { q: "", niche: "", area: "", platform: "", signal: "", minScore: null, maxScore: null, hasEmail: false, good: false, lead: "", sort: "newest", page: 1 };

const site = (name: string) => `https://${name}.example`;
const found = (name: string, fields: object = {}) => ProspectInput.parse({ business_name: name, website: site(name), email: `owner@${name}.example`, lead_type: "email-ready", ...fields });
const addLead = (name: string) => addLeadRows([{ business_name: name, website: site(name), email: `owner@${name}.example` }]);
const listed = async (filters: Partial<Filters>) => {
  const { rows, total } = await searchProspects({ ...NO_FILTERS, ...filters });
  return { total, names: rows.map((row) => row.businessName).sort() };
};

async function assertListsMatch() {
  const counts = await goodLeadCounts();
  assert.equal(counts.inPipeline + counts.notInPipeline, counts.good);
  assert.equal((await listed({ good: true })).total, counts.good);
  assert.equal((await listed({ good: true, lead: "yes" })).total, counts.inPipeline);
  assert.equal((await listed({ good: true, lead: "no" })).total, counts.notInPipeline);
  assert.equal((await listed({})).total, counts.searched);
  return counts;
}

test("an empty database has no good leads", async () => {
  assert.deepEqual(await assertListsMatch(), { good: 0, inPipeline: 0, notInPipeline: 0, searched: 0 });
});

test("a good lead needs a redesign, an email, a website and a name", async () => {
  await addLead("linked");
  await upsertProspects([
    found("linked"),
    found("waiting", { niche: "bakery" }),
    found("waiting-too"),
    found("modern", { lead_type: "not-outdated" }),
    found("no-email", { email: "" }),
    found("no-website", { place_id: "no-website", website: "" }),
    found("no-name", { business_name: "" }),
  ]);
  assert.deepEqual(await assertListsMatch(), { good: 3, inPipeline: 1, notInPipeline: 2, searched: 7 });
  assert.deepEqual((await listed({ good: true, lead: "yes" })).names, ["linked"]);
  assert.deepEqual((await listed({ good: true, lead: "no" })).names, ["waiting", "waiting-too"]);
  assert.deepEqual((await listed({ good: true, niche: "bakery" })).names, ["waiting"], "it combines with the other filters");
});

test("a lead that opted out is no good lead, and one still in Pipeline is", async () => {
  await addLead("active");
  await addLead("opted-out");
  await upsertProspects([found("active"), found("opted-out"), found("waiting")]);
  assert.deepEqual(await assertListsMatch(), { good: 3, inPipeline: 2, notInPipeline: 1, searched: 3 });
  await database.update(businesses).set({ stage: "opted_out" }).where(eq(businesses.businessName, "opted-out"));
  assert.deepEqual(await assertListsMatch(), { good: 2, inPipeline: 1, notInPipeline: 1, searched: 3 });
  assert.deepEqual((await listed({ good: true, lead: "yes" })).names, ["active"]);
});

test("a do-not-contact key blocks its business, and a shared domain blocks nobody", async () => {
  await upsertProspects([
    found("by-email-domain", { website: site("another") }),
    found("by-website", { email: "website@gmail.com" }),
    found("by-address", { email: "Asked@Gmail.com" }),
    found("by-rr-address", { email: "asked@nycap.rr.com" }),
    found("by-place", { place_id: "asked" }),
    found("other-gmail", { email: "fine@gmail.com" }),
    found("other-rr", { email: "fine@nycap.rr.com" }),
    found("on-yelp", { place_id: "on-yelp", website: "https://yelp.com/biz/on-yelp" }),
  ]);
  assert.equal((await goodLeadCounts()).good, 8);
  const shared = ["gmail.com", "nycap.rr.com", "yelp.com"];
  await database.insert(doNotContact).values(shared.map((domain) => ({ domain })));
  assert.equal((await goodLeadCounts()).good, 8, "a shared domain blocks nobody");
  const keys = ["by-email-domain.example", "by-website.example", "asked@gmail.com", "asked@nycap.rr.com", "place:asked"];
  await database.insert(doNotContact).values(keys.map((domain) => ({ domain })));
  assert.deepEqual(await assertListsMatch(), { good: 3, inPipeline: 0, notInPipeline: 3, searched: 8 });
  assert.deepEqual((await listed({ good: true })).names, ["on-yelp", "other-gmail", "other-rr"]);
});
