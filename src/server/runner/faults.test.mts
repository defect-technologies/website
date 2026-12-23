/**
 * A broken build computer can't use up leads: its faults don't count against them, repeated failures stop Claude work,
 * and a report sent twice applies once.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { alerts, claim, closeDatabase, database, fail, jobsOf, lead, newPreview, openFlags, poll, resetQueue, succeed } from "./queueTestSetup.mjs";

after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { activity, previewJobs } = await import("../db/schema");
const { claimJob, failuresInARow, requestPreview, spentToday, updateJob } = await import("./jobs");
const { reportDone } = await import("./api");
const { raiseFlag } = await import("../bots/flags");
const { closeRunnerStopFlags, STOP_HEADLINE } = await import("./faults");
const { runnerSettings, updateRunnerSettings } = await import("./settings");
const { BoardsBody, reportBoards } = await import("./boards");
const { headlineProblem } = await import("@/lib/flags");
const { FAULT_STEP, NO_FAILURES } = await import("@/lib/previewJobs");

beforeEach(resetQueue);

const queued = async (fields: Record<string, unknown> = {}) => {
  const business = await lead(fields);
  await requestPreview(business, "one@example.com");
  return business;
};

test("a machine fault puts the job back without counting against the lead", async () => {
  const business = await queued();
  await fail((await claim()).job.id, "machine");
  const jobs = await jobsOf(business.id);
  assert.equal(jobs.length, 1, "no new job");
  assert.deepEqual([jobs[0].status, jobs[0].faults, jobs[0].claimedAt], ["queued", 1, null]);
  assert.equal(await failuresInARow(business.id), 0);
});

test("three machine faults stop Claude builds with one urgent email, launches still go, and Resume clears it", async () => {
  await queued();
  await queued();
  await queued();
  for (let index = 0; index < 3; index++) await fail((await claim()).job.id, "machine");
  assert.equal(headlineProblem(STOP_HEADLINE), null);
  assert.deepEqual(alerts.map((flag) => flag.headline), [STOP_HEADLINE]);
  const answer = (await poll()) as Response;
  assert.equal(answer.status, 204);
  assert.equal(answer.headers.get("X-Runner-Stopped"), "1");

  const paid = await lead({ stage: "paid", paidAt: new Date(), previewUrl: "https://seen.vercel.app" });
  await requestPreview(paid, "one@example.com", "", "launch");
  const launch = await claim();
  assert.equal(launch.job.kind, "launch");
  await updateJob(launch.job.id, { status: "done", finishedAt: new Date() });

  await updateRunnerSettings({ stopped: null, failureStreak: NO_FAILURES }, "one@example.com");
  const cleanup = "Delete a removed business's files from the build computer";
  await raiseFlag("runner", null, { headline: cleanup, needs: "fix", ask: "Run the erase command.", options: [], fixer: "boris", topic: "other", urgent: false, details: "" });
  await closeRunnerStopFlags("one@example.com");
  assert.deepEqual((await openFlags()).map((flag) => flag.headline), [cleanup]);
  assert.equal((await claim()).job.kind, "preview");
});

test("with a runner that names no fault, three different leads failing in a row stop it, and a success between resets", async () => {
  const buildOnce = async (outcome: "fails" | "succeeds") => {
    await queued();
    const { job } = await claim();
    if (outcome === "succeeds") return succeed(job.id);
    await fail(job.id);
    await fail((await claim()).job.id);
  };
  await buildOnce("fails");
  await buildOnce("fails");
  await buildOnce("succeeds");
  await buildOnce("fails");
  await buildOnce("fails");
  assert.equal((await runnerSettings()).stopped, null);
  await queued();
  await fail((await claim()).job.id);
  assert.match((await runnerSettings()).stopped!.reason, /three different businesses/);
});

test("a build that fails on its own ends a run of build computer faults", async () => {
  await requestPreview(await lead(), "one@example.com");
  await fail((await claim()).job.id, "machine");
  await fail((await claim()).job.id, "machine");
  await fail((await claim()).job.id);
  await fail((await claim()).job.id, "machine");
  assert.equal((await runnerSettings()).stopped, null);
});

test("a job cut off three times fails with a card, and the next job is reached", async () => {
  const first = await queued();
  // Each claim after the first finds the job still marked as building, so the runner was cut off.
  for (let index = 0; index < 3; index++) await claim();
  await updateRunnerSettings({ failureStreak: NO_FAILURES }, "one@example.com");
  const second = await queued();
  const next = await claim();
  const [stopped] = await jobsOf(first.id);
  assert.deepEqual([stopped.status, stopped.step, stopped.faults], ["failed", FAULT_STEP, 3]);
  assert.ok((await openFlags()).some((flag) => flag.businessId === first.id && flag.topic === "build"));
  assert.equal(next.lead.id, second.id);
  assert.equal(await failuresInARow(first.id), 0);
});

test("a launch that can't be handed out fails after three polls, and the next preview is reached", async () => {
  const keyless = await lead({ slug: "keyless", stage: "paid", paidAt: new Date(), previewUrl: "https://seen.vercel.app" });
  await requestPreview(keyless, "one@example.com", "", "launch");
  const business = await queued();
  for (let index = 0; index < 3; index++) await assert.rejects(poll(), { status: 503 });
  assert.deepEqual((await jobsOf(keyless.id)).map((job) => job.status), ["failed"]);
  assert.equal((await claim()).lead.id, business.id);
  assert.ok((await openFlags()).some((flag) => flag.businessId === keyless.id && flag.topic === "launch"));
});

test("the same report sent twice applies once", async () => {
  const business = await queued();
  const { job } = await claim();
  const previewUrl = newPreview();
  const report = () => reportDone(job.id, { status: "done", business: undefined, previewUrl, criticVerdict: "revise" });
  const results = await Promise.allSettled([report(), report()]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((results.find((result) => result.status === "rejected") as PromiseRejectedResult).reason.status, 503);
  assert.equal((await openFlags()).length, 1);
  const held = await database.select().from(activity).where(eq(activity.businessId, business.id));
  assert.equal(held.filter((row) => row.action === "built a preview").length, 1);
});

test("a report that could not be applied can be sent again", async () => {
  await queued();
  const { job } = await claim();
  await assert.rejects(reportDone(job.id, { status: "done", business: undefined }), { status: 400 });
  await succeed(job.id);
});

test("a usage pause and a clean stop add no fault", async () => {
  const business = await queued();
  const { job } = await claim();
  await reportDone(job.id, { status: "waiting_for_usage", business: undefined, apiEquivalentUsd: 1.5 });
  const [waiting] = await jobsOf(business.id);
  assert.deepEqual([waiting.status, waiting.faults, waiting.apiEquivalentUsd], ["queued", 0, 1.5]);
  assert.deepEqual((await runnerSettings()).failureStreak, NO_FAILURES);
});

test("today's cost includes failed builds and jobs that made boards", async () => {
  await queued();
  const first = await claim();
  await reportDone(first.job.id, { status: "failed", business: undefined, skipped: true, apiEquivalentUsd: 2 });
  const business = await queued();
  const { job } = await claim();
  const picture = `https://teststore.public.blob.vercel-storage.com/boards/${business.id}/job/a.jpg`;
  process.env.BRAND_FILES_READ_WRITE_TOKEN = "vercel_blob_rw_TestStore_secret";
  const options = ["a", "b", "c"].map((letter) => ({
    letter,
    name: letter,
    palette: {},
    fonts: { heading: "Zilla Slab", body: "DM Sans" },
    layout: "type-led",
    controls: { shape: "square", fill: "solid", case: "sentence", weight: "bold", link: "underline" },
    motif: { name: "Sunburst", from: "Their logo." },
    pictures: { board: picture, desktop: picture, phone: picture },
  }));
  await reportBoards(job.id, BoardsBody.parse({ options, apiEquivalentUsd: 3, tokens: 10, minutes: 4 }));
  assert.equal(await spentToday(), 5);
  const [row] = await database.select().from(previewJobs).where(eq(previewJobs.id, job.id));
  assert.deepEqual([row.tokens, row.minutes, row.reportingAt], [10, 4, null]);
});

test("a job whose report is being applied is not taken for cut off", async () => {
  const business = await queued();
  const { job } = await claim();
  await updateJob(job.id, { reportingAt: new Date() });
  await poll();
  assert.equal((await jobsOf(business.id))[0].faults, 0);
  await updateJob(job.id, { reportingAt: null, status: "queued" });
  assert.ok(await claimJob("runner-1", job.id));
});
