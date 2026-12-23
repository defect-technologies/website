/**
 * What the old website did that the new one doesn't follows the preview the owner is shown.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { claim, closeDatabase, database, jobsOf, lead, leadNow, resetQueue } from "../runner/queueTestSetup.mjs";

after(closeDatabase);
const { previewJobs } = await import("../db/schema");
const { oldSiteLossesFor } = await import("./oldSiteLosses");
const { reportDone, DoneBody } = await import("../runner/api");
const { requestPreview } = await import("../runner/jobs");
const { buildAndLaunchState } = await import("../bots/sites");

beforeEach(resetQueue);

async function built(oldSiteLosses?: { kind: string; name: string }[]) {
  const business = await lead();
  await requestPreview(business, "one@example.com");
  const { job } = await claim();
  await reportDone(job.id, DoneBody.parse({ status: "done", previewUrl: "https://new.preview.defect.tech", ...(oldSiteLosses ? { oldSiteLosses } : {}) }));
  return leadNow(business.id);
}

test("the runner's losses are kept with the job and read back as sentences", async () => {
  const business = await built([{ kind: "booking", name: "Calendly" }]);
  assert.deepEqual((await jobsOf(business.id))[0].result, { losses: [{ kind: "booking", name: "Calendly" }] });
  const sentences = ["Calendly isn't linked on your new website yet."];
  assert.deepEqual(await oldSiteLossesFor(business), sentences);
  assert.deepEqual((await buildAndLaunchState(business)).oldSiteLosses, sentences);
});

test("a runner that reports none leaves the list empty", async () => {
  const business = await built();
  assert.equal((await jobsOf(business.id))[0].result, null);
  assert.deepEqual(await oldSiteLossesFor(business), []);
});

test("the list is the one of the build behind the owner's link, and repairs kept beside it don't disturb it", async () => {
  const business = await built([{ kind: "chat", name: "Tawk" }]);
  const job = { businessId: business.id, requestedBy: "one@example.com", status: "done" as const, finishedAt: new Date(Date.now() + 60_000) };
  await database.insert(previewJobs).values({ ...job, previewUrl: "https://held.preview.defect.tech", result: { losses: [] } });
  assert.deepEqual(await oldSiteLossesFor(business), ["The Tawk chat box isn't on your new website."]);
  await database.insert(previewJobs).values({ ...job, previewUrl: business.previewUrl, result: { repairs: [], losses: [{ kind: "map", name: "Google Maps" }] } });
  assert.deepEqual(await oldSiteLossesFor(business), ["The Google Maps map isn't on your new website."]);
});
