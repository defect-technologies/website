/**
 * An owner puts their website on another domain than the one we found, before or after it goes online.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { closeDatabase, database, jobsOf, lead, leadNow, resetQueue } from "../runner/queueTestSetup.mjs";

const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});

const { eq } = await import("drizzle-orm");
const { businesses } = await import("../db/schema");
const { claimNext, reportDone } = await import("../runner/api");
const { goLive } = await import("../runner/goLive");
const { runnerStatus } = await import("../runner/status");
const { openPortal, portalSitesFor } = await import("../sites/clientSites");
const { chooseDomain } = await import("./chooseDomain");
const { goingLiveFor } = await import("./goingLive");

beforeEach(resetQueue);

const OWNER = "owner@gmail.com";
const PREVIEW = "https://first-abc.preview.defect.tech";

async function client(fields = {}) {
  const row = await lead({ previewUrl: PREVIEW, stage: "paid", paidAt: new Date(), website: "https://old-site.com", email: OWNER, ...fields });
  await openPortal(row, OWNER, "test");
  return row;
}

const goingNow = async (slug: string) => goingLiveFor((await portalSitesFor(OWNER)).find((site) => site.slug === slug)!);

type Claim = { job: { id: string }; launch: { domain: string; previewUrl: string } };
const claimLaunch = async () => (await claimNext({ name: "lane" } as never, new Request("https://defect.tech/api/runner/next?runner=lane&can=launch&only=launch"))) as Claim;

async function launchNow(domain: string) {
  const claim = await claimLaunch();
  const records = [{ host: domain, type: "A" as const, name: "@", value: "76.76.21.21" }];
  await reportDone(claim.job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: "https://site.vercel.app", records } } as never);
  return claim;
}

test("before the launch the domain is saved, and the launch is for it", async () => {
  const row = await client();
  assert.equal(await chooseDomain(row, "www.new-name.com", OWNER), "saved");
  assert.deepEqual(await jobsOf(row.id), []);
  await goLive(await leadNow(row.id), OWNER);
  assert.equal((await claimLaunch()).launch.domain, "new-name.com");
});

test("a website that is online is launched again at the version that is live, and shows settings for the new domain only", async () => {
  const row = await client();
  await goLive(row, OWNER);
  await launchNow("old-site.com");
  await database.update(businesses).set({ previewUrl: "https://newer-abc.preview.defect.tech" }).where(eq(businesses.id, row.id));

  assert.equal(await chooseDomain(await leadNow(row.id), "second-name.com", OWNER), "saved");
  const waiting = await goingNow(row.slug);
  assert.deepEqual([waiting?.domain, waiting?.settingUpDomain, waiting?.records, waiting?.steps.domain], ["second-name.com", "working", [], "current"]);

  const claim = await launchNow("second-name.com");
  assert.deepEqual([claim.launch.domain, claim.launch.previewUrl], ["second-name.com", PREVIEW]);
  assert.equal((await goingNow(row.slug))?.settingUpDomain, null);
  assert.equal((await leadNow(row.id)).siteUrl, "https://second-name.com");
});

test("a domain is refused when another client has it, a launch is under way or the plan has ended", async () => {
  await client({ siteUrl: "https://theirs.com" });
  const row = await client();
  assert.equal(await chooseDomain(row, "theirs.com", OWNER), "taken");
  assert.equal(await chooseDomain({ ...row, planEndsAt: new Date(0) }, "third-name.com", OWNER), "no-plan");
  await goLive(row, OWNER);
  await claimLaunch();
  assert.equal(await chooseDomain(row, "third-name.com", OWNER), "busy");
  assert.equal((await leadNow(row.id)).launchDomain, "");
});

test("a cancelled client's launch is on hold, not in the queue, since no runner takes it", async () => {
  const row = await client();
  await goLive(row, OWNER);
  await database.update(businesses).set({ cancelledAt: new Date(), planEndsAt: new Date() }).where(eq(businesses.id, row.id));
  const { queue, onHold } = await runnerStatus();
  assert.deepEqual([queue.length, onHold.map((job) => job.businessId)], [0, [row.id]]);
  assert.ok((await claimLaunch()) instanceof Response);
});
