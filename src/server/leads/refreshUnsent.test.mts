import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.ENGINE_TOKEN = "engine-test-token";

const closeDatabase = await startEmptyTestDatabase();
const { refreshUnsentLeads } = await import("./refreshUnsent");
const { ProspectInput } = await import("../prospects");
const route = await import("@/app/api/engine/prospects/route");
const { db } = await import("../db/client");
const { activity, businesses, prospects } = await import("../db/schema");
after(closeDatabase);

const stored = {
  slug: "shop",
  linkCode: "abc123",
  businessName: "Sunrise Bakery",
  website: "https://sunrise.example",
  placeId: "place-1",
  email: "hello@agency.example",
  outdatedSignals: "old-copyright,no-viewport",
  emailProblem: "your site still says © 2019",
  problemSummary: "old summary",
};
const audit = (given: Record<string, unknown> = {}) =>
  ProspectInput.parse({
    place_id: "place-1",
    website: "https://sunrise.example",
    reachable: true,
    signals: ["no-viewport"],
    problem_summary: "cut off on phones",
    lead_type: "email-ready",
    email: "owner@sunrise.example",
    emails: ["owner@sunrise.example"],
    audit: { rejected_emails: ["Hello@Agency.example"] },
    ...given,
  });

async function lead(given: Partial<typeof businesses.$inferInsert> = {}) {
  await (await db()).insert(businesses).values({ ...stored, ...given });
}
const saved = async () => (await (await db()).select().from(businesses).where(eq(businesses.slug, "shop")))[0];

async function clear() {
  for (const table of [activity, prospects, businesses]) await (await db()).delete(table);
}
beforeEach(clear);

test("a fresh audit replaces the old claims and the agency's address", async () => {
  await lead();
  assert.equal(await refreshUnsentLeads([audit()]), 1);
  const after = await saved();
  assert.equal(after.email, "owner@sunrise.example");
  assert.equal(after.problemSummary, "cut off on phones");
  assert.equal(after.outdatedSignals, "no-viewport");
  assert.equal(after.emailProblem, "");
});

test("an address a person typed is kept, and a problem line whose signals all remain stays", async () => {
  await lead({ email: "typed@sunrise.example", outdatedSignals: "no-viewport" });
  await refreshUnsentLeads([audit()]);
  const after = await saved();
  assert.equal(after.email, "typed@sunrise.example");
  assert.equal(after.emailProblem, stored.emailProblem);
});

test("another company's address that the page never showed goes, unless a person set it", async () => {
  const unseen = { email: "info@font-maker.example" };
  await lead(unseen);
  await refreshUnsentLeads([audit({ email: "", emails: [] })]);
  assert.equal((await saved()).email, "");

  await clear();
  await lead(unseen);
  await (await db()).insert(activity).values({ actor: "founder", action: "edited lead", businessId: (await saved()).id });
  await refreshUnsentLeads([audit()]);
  assert.equal((await saved()).email, unseen.email);

  await clear();
  await lead({ ...unseen, source: "queued" });
  await refreshUnsentLeads([audit()]);
  assert.equal((await saved()).email, unseen.email);
});

test("an address at a shared provider stays when the audit does not see it", async () => {
  await lead({ email: "sunrise@gmail.com" });
  await refreshUnsentLeads([audit({ email: "", emails: [] })]);
  assert.equal((await saved()).email, "sunrise@gmail.com");
});

test("broken, placeholder, font-author and glued addresses are replaced even at shared providers", async () => {
  for (const bad of ["impallari@gmail.com", "example@gmail.com", "nfuzzyscape.la@gmail.com", "#", "info%40sunrise.example", "owner@sunrise.example</a><br />"]) {
    await clear();
    await lead({ email: bad });
    await refreshUnsentLeads([audit({ email: "fuzzyscape.la@gmail.com", emails: ["fuzzyscape.la@gmail.com"] })]);
    assert.equal((await saved()).email, "fuzzyscape.la@gmail.com", bad);
  }
});

test("a fresh audit refreshes an unconfirmed business name, but never one a founder confirmed", async () => {
  await lead({ businessName: "Los Angeles & OC", nameConfirmedBy: "" });
  await refreshUnsentLeads([audit({ business_name: "Sunrise Bakery" })]);
  assert.equal((await saved()).businessName, "Sunrise Bakery");

  await clear();
  await lead({ businessName: "Founder Name", nameConfirmedBy: "brendan@defect.tech" });
  await refreshUnsentLeads([audit({ business_name: "Sunrise Bakery" })]);
  assert.equal((await saved()).businessName, "Founder Name");
});

test("a chain loses its address, so nothing can send", async () => {
  await lead();
  await refreshUnsentLeads([audit({ lead_type: "chain" })]);
  assert.equal((await saved()).email, "");
});

test("an emailed, requested or opted-out lead is left alone, and so is an unreachable site's", async () => {
  for (const given of [{ firstSentAt: new Date() }, { paidAt: new Date() }, { source: "request" as const }, { stage: "opted_out" as const }, {}]) {
    await (await db()).delete(businesses);
    await lead(given);
    const inputs = Object.keys(given).length ? [audit()] : [audit({ reachable: false })];
    assert.equal(await refreshUnsentLeads(inputs), 0, JSON.stringify(given));
    assert.equal((await saved()).problemSummary, "old summary");
  }
});

const authorized = { authorization: "Bearer engine-test-token" };

test("the engine route says how many leads it refreshed and lists the unsent ones", async () => {
  await lead({ placeId: null });
  const listed = await route.GET(new Request("https://defect.tech/api/engine/prospects?unsentLeads=1", { headers: authorized }));
  assert.deepEqual(await listed.json(), { leads: [{ place_id: "", website: "https://sunrise.example" }] });
  const posted = await route.POST(new Request("https://defect.tech/api/engine/prospects", { method: "POST", headers: authorized, body: JSON.stringify({ prospects: [audit()] }) }));
  assert.equal((await posted.json()).refreshed, 1);
});
