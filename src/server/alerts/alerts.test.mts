/**
 * How the founders hear that something broke: the second mail service, the cron check-ins, the site check and the
 * analytics count.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, beforeEach, describe, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.ADMIN_EMAILS = "one@example.com,two@example.com";
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.CRON_SECRET = "test-cron-secret";

let gmailWorks = true;
let resendReady = true;
let resendWorks = true;
let resent: { to: string; subject: string; text: string }[] = [];
mock.module(new URL("../mail/outbox.ts", import.meta.url).href, {
  namedExports: {
    deliver: async () => {
      if (!gmailWorks) throw new Error("the token was revoked");
      return {};
    },
    connectedMailboxes: async () => [{ id: "studio", email: "hello@defect.tech" }],
    sendingMailbox: async () => null,
  },
});
mock.module(new URL("../editor/linkSender.ts", import.meta.url).href, {
  namedExports: {
    emailReady: () => resendReady,
    sendPlainEmail: async (email: { to: string; subject: string; text: string }) => {
      if (!resendWorks) throw new Error("Resend refused");
      resent.push(email);
    },
  },
});
let brokenCounts = new Set<string>();
mock.module(new URL("../integrations/webAnalytics.ts", import.meta.url).href, {
  namedExports: {
    billableEvents: async (project: string) => {
      if (brokenCounts.has(project)) throw new Error("Vercel timed out");
      return { events: 200_000, off: false };
    },
  },
});

const realFetch = globalThis.fetch;
const realConsole = { error: console.error };
console.error = () => {};
const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  console.error = realConsole.error;
  await closeDatabase();
});

const { db } = await import("../db/client");
const { activity, businesses, clientSites, flags, settings } = await import("../db/schema");
const { emailFounders } = await import("../flags/notify");
const { cronRoute } = await import("./cronRoute");
const { checkSites, siteProblem } = await import("./siteCheck");
const { checkAnalyticsSpend } = await import("./analyticsSpend");
const { closeFlagsOn } = await import("../bots/flags");
const database = await db();

beforeEach(async () => {
  gmailWorks = true;
  resendReady = true;
  resendWorks = true;
  resent = [];
  brokenCounts = new Set();
  await database.delete(flags);
  await database.delete(activity);
  await database.delete(settings);
  await database.delete(clientSites);
  await database.delete(businesses);
});

describe("founder email", () => {
  test("goes through Resend to each founder when the studio inbox fails, and says why", async () => {
    gmailWorks = false;
    await emailFounders("Something broke", "Details.");
    assert.deepEqual(resent.map((email) => email.to), ["one@example.com", "two@example.com"]);
    assert.match(resent[0].text, /^Details\.\n\nSent by the backup mail service because the studio inbox failed: the token was revoked$/);
  });

  test("uses only the studio inbox while it works", async () => {
    await emailFounders("Fine", "Details.");
    assert.deepEqual(resent, []);
  });

  test("fails with the inbox's error when Resend is not set up or refuses everyone", async () => {
    gmailWorks = false;
    resendReady = false;
    await assert.rejects(emailFounders("Lost", "x"), /token was revoked/);
    resendReady = true;
    resendWorks = false;
    await assert.rejects(emailFounders("Lost", "x"), /token was revoked/);
  });
});

describe("cron check-ins", () => {
  let pings: string[] = [];
  const call = (handler: () => Promise<Response>, token = "test-cron-secret") => cronRoute("cron-test", handler)(new Request("https://defect.tech/api/cron/test", { headers: { authorization: `Bearer ${token}` } }));
  const ok = async () => new Response("ok");

  beforeEach(() => {
    pings = [];
    process.env.HC_PING_KEY = "ping-key";
    globalThis.fetch = (async (url: string) => {
      pings.push(url);
      return new Response("OK");
    }) as unknown as typeof fetch;
  });
  after(() => void delete process.env.HC_PING_KEY);

  test("a call without the token gets 401, and nothing runs or pings", async () => {
    let ran = false;
    assert.equal((await call(async () => ((ran = true), ok()), "wrong")).status, 401);
    assert.equal(ran, false);
    assert.deepEqual(pings, []);
  });

  test("success pings the check, and an error answer or a throw pings its failure address", async () => {
    await call(ok);
    await call(async () => new Response("no", { status: 500 }));
    await assert.rejects(call(async () => Promise.reject(new Error("boom"))), /boom/);
    const address = "https://hc-ping.com/ping-key/cron-test";
    assert.deepEqual(pings, [`${address}?create=1`, `${address}/fail?create=1`, `${address}/fail?create=1`]);
  });

  test("a ping that fails does not fail the run, and without a key none is sent", async () => {
    globalThis.fetch = (async () => Promise.reject(new Error("offline"))) as typeof fetch;
    assert.equal((await call(ok)).status, 200);
    delete process.env.HC_PING_KEY;
    globalThis.fetch = (async () => assert.fail("pinged without a key")) as typeof fetch;
    assert.equal((await call(ok)).status, 200);
  });

  test("every cron route reports its runs under its own name", () => {
    const folder = new URL("../../app/api/cron/", import.meta.url);
    for (const name of readdirSync(folder)) {
      assert.match(readFileSync(new URL(`${name}/route.ts`, folder), "utf8"), new RegExp(`cronRoute\\("cron-${name}"`), name);
    }
  });
});

const page = (body: string, status = 200) => new Response(body, { status });
const noWait = async () => {};

async function launchedSite(slug: string, businessName = `${slug} shop`) {
  const [lead] = await database.insert(businesses).values({ slug, linkCode: slug, businessName, stage: "live", launchedAt: new Date(), vercelProjectId: `prj-${slug}` } as never).returning();
  await database.insert(clientSites).values({ slug, ownerEmail: `owner@${slug}.example`, url: `https://${slug}.example`, businessId: lead.id, createdBy: "test" });
  return lead;
}

describe("the site check", () => {
  test("a page with a title is up, and one that errors, hangs or is blank is down after three tries", async () => {
    assert.equal(await siteProblem("https://a.example", (async () => page("<title>Shop</title>")) as typeof fetch, noWait), null);
    const failures = [async () => page("<title>Error</title>", 500), async () => page("<html><title> </title></html>"), async () => Promise.reject(new DOMException("timed out", "TimeoutError"))];
    for (const answer of failures) {
      let tries = 0;
      const problem = await siteProblem("https://a.example", (async () => ((tries += 1), answer())) as typeof fetch, noWait);
      assert.ok(problem);
      assert.equal(tries, 3);
    }
  });

  test("raises one card for each outage, closes it on recovery and raises it again for a new one", async () => {
    await launchedSite("acme");
    let status = 503;
    const fetchImpl = (async () => page("<title>Shop</title>", status)) as typeof fetch;
    const cards = async () => database.select().from(flags);
    assert.deepEqual(await checkSites(fetchImpl, noWait), { checked: 1, down: ["acme"] });
    await checkSites(fetchImpl, noWait);
    const [first, ...others] = await cards();
    let card = first;
    assert.equal(others.length, 0);
    assert.equal(card.headline, "acme shop's website isn't loading");
    assert.equal(card.priority, "urgent");
    assert.equal(card.reports, 1);
    status = 200;
    assert.deepEqual(await checkSites(fetchImpl, noWait), { checked: 1, down: [] });
    [card] = await cards();
    assert.equal(card.status, "closed");
    status = 503;
    await checkSites(fetchImpl, noWait);
    assert.equal((await cards()).filter((each) => each.status === "open").length, 1);
  });

  test("leaves out a client who left once their hosting time is over", async () => {
    const lead = await launchedSite("acme");
    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    await database.update(businesses).set({ cancelledAt: daysAgo(10), planEndsAt: daysAgo(5) }).where(eq(businesses.id, lead.id));
    assert.deepEqual(await checkSites(down, noWait), { checked: 1, down: ["acme"] });
    await database.update(businesses).set({ cancelledAt: daysAgo(31) }).where(eq(businesses.id, lead.id));
    assert.deepEqual(await checkSites(down, noWait), { checked: 0, down: [] });
  });

  const down = (async () => page("<title>Shop</title>", 503)) as typeof fetch;
  const upOnly = (slug: string) => (async (url: string) => page("<title>Shop</title>", url.includes(`${slug}.example`) ? 200 : 503)) as unknown as typeof fetch;

  test("keeps the card open when a launch finishes and the site still does not load", async () => {
    const lead = await launchedSite("acme");
    await checkSites(down, noWait);
    await closeFlagsOn(lead.id, ["launch"], "Closed itself: the site launched.", "runner");
    await checkSites(down, noWait);
    assert.deepEqual((await database.select().from(flags)).map((card) => card.status), ["open"]);
  });

  test("closes only the recovered business's card, even when two share a name or one was renamed", async () => {
    const north = await launchedSite("north", "Twin Bakery");
    const south = await launchedSite("south", "Twin Bakery");
    await checkSites(down, noWait);
    await database.update(businesses).set({ businessName: "North Bakery" }).where(eq(businesses.id, north.id));
    await checkSites(upOnly("north"), noWait);
    const status = Object.fromEntries((await database.select().from(flags)).map((card) => [card.businessId, card.status]));
    assert.deepEqual(status, { [north.id]: "closed", [south.id]: "open" });
  });
});

test("one site Vercel will not count is named, and the spend alert still goes out for the others", async () => {
  for (const slug of ["a", "b", "c", "d", "e", "f"]) await launchedSite(slug);
  brokenCounts = new Set(["prj-b"]);
  const check = await checkAnalyticsSpend(new Date("2026-12-10T12:00:00Z"));
  assert.deepEqual(check.failed, ["b"]);
  assert.equal(check.events, 1_000_000);
  assert.equal(check.alerted, true);
});
