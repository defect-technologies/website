import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://defect.tech";

const delivered: string[] = [];
let visitors = 3;
let gmailAnswers = true;
class SendOutcomeUnknown extends Error {}
mock.module("../mail/gmail", { namedExports: { SendOutcomeUnknown } });
mock.module("../onboarding/welcome", { namedExports: { STUDIO_NAME: "Defect Technologies", studioMailboxId: async () => null } });
async function deliver(build: (from: null) => { to: string }) {
  delivered.push(build(null).to);
  if (!gmailAnswers) throw new SendOutcomeUnknown("Gmail did not answer. The email may have gone out.");
}
mock.module("../mail/outbox", { namedExports: { deliver } });
mock.module("../portal/context", { namedExports: { analyticsProject: (site: { slug: string }) => site.slug } });
const none = { now: 0, before: 0 };
mock.module("../integrations/webAnalytics", {
  namedExports: {
    analyticsBetween: async () => ({
      state: "ok",
      data: { days: [], visitors: { now: visitors, before: 0 }, pageviews: { now: visitors, before: 0 }, actions: { Call: none, Directions: none, Email: none, Book: none }, pages: [], sources: [], actionPages: [], actionSources: [], week: [] },
    }),
  },
});

const closeDatabase = await startEmptyTestDatabase();
const { sendMonthlyReports } = await import("./monthlyReport");
const { db } = await import("../db/client");
const { activity, businesses, clientSites, flags, settings } = await import("../db/schema");
after(closeDatabase);

async function site(slug: string, given: Partial<typeof businesses.$inferInsert> = {}) {
  const [business] = await (await db())
    .insert(businesses)
    .values({ slug, linkCode: `code-${slug}`, businessName: slug, launchedAt: new Date("2031-01-10T00:00:00Z"), ...given })
    .returning();
  await (await db()).insert(clientSites).values({ slug, ownerEmail: `${slug}@example.com`, url: `https://${slug}.example.com`, businessId: business.id, createdBy: "test" });
}

const APRIL_1 = new Date("2031-04-01T16:00:00Z");

beforeEach(async () => {
  delivered.length = 0;
  visitors = 3;
  gmailAnswers = true;
  for (const table of [activity, flags, clientSites, businesses, settings]) await (await db()).delete(table);
});

test("a quiet month still gets its report", async () => {
  await site("quiet");
  assert.deepEqual(await sendMonthlyReports(APRIL_1), { quiet: "sent" });
  assert.deepEqual(delivered, ["quiet@example.com"]);
});

test("a report Gmail did not confirm is handed over once and put in front of the founders", async () => {
  await site("silent");
  gmailAnswers = false;
  assert.deepEqual(await sendMonthlyReports(APRIL_1), { silent: "unconfirmed" });
  gmailAnswers = true;
  assert.deepEqual(await sendMonthlyReports(new Date("2031-04-02T16:00:00Z")), {});
  assert.deepEqual(delivered, ["silent@example.com"]);
  const [card] = await (await db()).select().from(flags);
  assert.equal(card.headline, "Did the monthly report to silent go out?");
});

test("all zeros are never emailed, are noted each day, and reach the founders on day 7", async () => {
  await site("zeros");
  visitors = 0;
  assert.deepEqual(await sendMonthlyReports(APRIL_1), { zeros: "unavailable" });
  assert.equal((await (await db()).select().from(flags)).length, 0);
  await sendMonthlyReports(new Date("2031-04-07T16:00:00Z"));
  assert.deepEqual(delivered, []);
  const [card] = await (await db()).select().from(flags);
  assert.equal(card.headline, "zeros has no monthly report yet");
  assert.equal((await (await db()).select().from(activity)).filter((entry) => entry.action === "monthly report failed").length, 2);
});

test("a site launched after the month, or cancelled before it, gets no report", async () => {
  await site("later", { launchedAt: new Date("2031-04-02T00:00:00Z") });
  await site("gone", { cancelledAt: new Date("2031-02-20T00:00:00Z") });
  await site("leaving", { cancelledAt: new Date("2031-03-15T00:00:00Z") });
  await site("paid-up", { cancelledAt: new Date("2031-02-20T00:00:00Z"), planEndsAt: new Date("2031-12-01T00:00:00Z") });
  assert.deepEqual(await sendMonthlyReports(APRIL_1), { gone: "not_live", later: "not_live", leaving: "sent", "paid-up": "sent" });
});

test("a plan that has ended gets no report, and one cancelled but still running does", async () => {
  await site("ended", { cancelledAt: new Date("2031-03-20T00:00:00Z"), planEndsAt: new Date("2031-03-25T00:00:00Z") });
  await site("running", { cancelledAt: new Date("2031-03-20T00:00:00Z"), planEndsAt: new Date("2031-04-20T00:00:00Z") });
  assert.deepEqual(await sendMonthlyReports(APRIL_1), { running: "sent" });
});
