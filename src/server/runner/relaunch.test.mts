/**
 * "Update all live sites": which sites it launches again, why it leaves the others, and the kit a site was launched on.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { closeDatabase, database, jobsOf, lead, resetQueue, succeed } from "./queueTestSetup.mjs";

const { relaunchLiveSites } = await import("./relaunch");
const { launchedKit, requestPreview, approvedPreviewOf } = await import("./jobs");
const { reportDone } = await import("./api");
const { businesses, clientSites } = await import("../db/schema");
const { eq } = await import("drizzle-orm");

after(closeDatabase);
beforeEach(async () => {
  await resetQueue();
  await database.delete(clientSites);
  await database.update(businesses).set({ launchedAt: null });
});

const LIVE_VERSION = "https://live-version.preview.defect.tech";

async function liveSite(name: string, fields: Record<string, unknown> = {}) {
  return lead({ businessName: name, stage: "live", paidAt: new Date(), launchedAt: new Date(), previewUrl: LIVE_VERSION, launchDomain: `${name.toLowerCase()}.example`, vercelProjectId: "prj", ...fields });
}

async function finishLaunch(business: Awaited<ReturnType<typeof liveSite>>, kitVersion?: string) {
  const { job } = await requestPreview(business, "test", "", "launch");
  const { claimJob } = await import("./jobs");
  await claimJob("runner-1", job.id);
  await reportDone(job.id, { status: "done", business: undefined, kitVersion, launch: { projectId: "prj", liveUrl: "https://x.vercel.app", records: [] } } as never);
}

const skippedWhy = (result: { skipped: { name: string; why: string }[] }) => Object.fromEntries(result.skipped.map(({ name, why }) => [name, why]));

test("launches the safe sites again with the version that is live, and says why it left each other one", async () => {
  const safe = await liveSite("Safe");
  await finishLaunch(safe);
  await liveSite("Handmade");
  const busy = await liveSite("Busy");
  await finishLaunch(busy);
  await requestPreview(busy, "test");
  const changed = await liveSite("Changed");
  await finishLaunch(changed);
  const rebuild = await requestPreview(changed, "test", "new photos");
  const { claimJob } = await import("./jobs");
  await claimJob("runner-1", rebuild.job.id);
  await succeed(rebuild.job.id);
  const unpaid = await liveSite("Unpaid");
  await finishLaunch(unpaid);
  await database.update(businesses).set({ paidAt: null }).where(eq(businesses.id, unpaid.id));
  await database.insert(clientSites).values({ slug: "studio", ownerEmail: "owner@studio.example", url: "https://studio.example", createdBy: "test" });

  const result = await relaunchLiveSites("one@example.com");
  assert.deepEqual(result.queued, ["Safe"]);
  assert.deepEqual(skippedWhy(result), {
    Busy: "A build or launch is already under way.",
    Changed: "It has changes the owner hasn't published.",
    Handmade: "Launched by hand, so update it by hand.",
    Unpaid: "This lead hasn't paid, so its site can't launch.",
    studio: "Launched by hand, so update it by hand.",
  });
  const queued = (await jobsOf(safe.id)).at(-1)!;
  assert.equal(queued.kind, "launch");
  assert.equal(approvedPreviewOf(queued), LIVE_VERSION);

  const again = await relaunchLiveSites("one@example.com");
  assert.deepEqual(again.queued, []);
  assert.equal(skippedWhy(again).Safe, "A build or launch is already under way.");
  assert.equal((await jobsOf(safe.id)).length, 2);
});

test("a launched client still being set up is updated, and a former client's site is left alone", async () => {
  const settingUp = await liveSite("Setup", { stage: "paid" });
  await finishLaunch(settingUp);
  const cancelled = await liveSite("Cancelled", { cancelledAt: new Date() });
  await finishLaunch(cancelled);
  const gone = await liveSite("Gone", { stage: "lost" });
  await finishLaunch(gone);

  const result = await relaunchLiveSites("one@example.com");
  assert.deepEqual(result.queued, ["Setup"]);
  assert.deepEqual(skippedWhy(result), {
    Cancelled: "They cancelled their plan, so update it by hand.",
    Gone: "They aren't marked as a client, so update it by hand.",
  });
});

test("the kit shown is the one the newest launch reported", async () => {
  const business = await liveSite("Kitted");
  assert.equal(await launchedKit(business.id), "");
  await finishLaunch(business, "0.20.0");
  await finishLaunch(business, "0.21.0");
  assert.equal(await launchedKit(business.id), "0.21.0");
  await finishLaunch(business);
  assert.equal(await launchedKit(business.id), "");
  assert.equal(await launchedKit(null), "");
});
