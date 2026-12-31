/**
 * What the admin says about the runner: where a business is while its chosen design is built, and when a queued job starts.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/.
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { closeDatabase, database, lead, resetQueue } from "./queueTestSetup.mjs";

const { designBoards, previewJobs } = await import("../db/schema");
const { updateRunnerSettings } = await import("./settings");
const { BOARDS_STEP, DEFAULT_RUNNER_SETTINGS } = await import("@/lib/previewJobs");
const { runnerStatus } = await import("./status");
const { pipeline } = await import("../pipeline");

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
const options = ["a", "b", "c"].map((letter) => ({ letter, name: `Option ${letter}`, pictures: { desktop: "", phone: "", board: "" } }));

after(closeDatabase);
beforeEach(async () => {
  await resetQueue();
  await updateRunnerSettings({ ...DEFAULT_RUNNER_SETTINGS, designBoards: true, autoQueue: false }, "one@example.com");
});

type JobFields = Partial<typeof previewJobs.$inferInsert>;

async function addJob(businessId: string, fields: JobFields) {
  const [job] = await database.insert(previewJobs).values({ businessId, requestedBy: "one@example.com", ...fields }).returning();
  return job;
}

const finished = (businessId: string, minutes: number, step = "") => addJob(businessId, { status: "done", step, minutes, finishedAt: ago(600) });

async function pastJobs() {
  const past = await lead({ businessName: "Past" });
  for (const minutes of [50, 60, 70]) await finished(past.id, minutes);
  // Resumed builds report only their last stretch, and many more jobs draw designs than build sites.
  for (const minutes of [1, 3, 3, 5]) await finished(past.id, minutes);
  for (const minutes of [8, 10, 12, 10, 10]) await finished(past.id, minutes, BOARDS_STEP);
}

/** A business whose founder chose design B, with the job that builds it: `taken` once the runner claimed that job. */
async function chosen(name: string, fields: JobFields, taken: boolean) {
  const owner = await lead({ businessName: name });
  const boards = await finished(owner.id, 10, BOARDS_STEP);
  const job = await addJob(owner.id, fields);
  await database.insert(designBoards).values({ businessId: owner.id, jobId: boards.id, options, pick: null, chosenLetter: "b", chosenBy: "one@example.com", chosenAt: ago(70), builtJobId: taken ? job.id : null } as never);
  return owner;
}

const running = (minutes: number): JobFields => ({ status: "running", runnerName: "laptop", step: "6/6 Outside review, round 3 of 3", claimedAt: ago(minutes), startedAt: ago(minutes) });
const minutesBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / MINUTE);

test("the site the runner builds from a chosen design is in Build, not in Design", async () => {
  const pool = await chosen("Pool", running(50), true);
  const { rows } = await pipeline();
  assert.deepEqual(rows.find((row) => row.business.id === pool.id)?.place, { step: "build", cause: "building" });
});

test("a usual build is a whole one, and jobs that draw designs have their own length", async () => {
  await pastJobs();
  await chosen("Pool", running(50), true);
  await chosen("Heron", { createdAt: ago(60) }, false);
  const fresh = await lead({ businessName: "Fresh" });
  await addJob(fresh.id, { createdAt: ago(50) });
  const last = await lead({ businessName: "Last" });
  await addJob(last.id, { createdAt: ago(40) });

  const { current, queue, minutes, now } = await runnerStatus();
  assert.equal(minutes, 60);
  assert.equal(current[0].eta.late, false);
  assert.deepEqual(queue.map((job) => [job.businessName, job.drawing, job.after]), [["Heron", false, null], ["Fresh", true, null], ["Last", true, null]]);
  assert.equal(minutesBetween(new Date(now), queue[0].startsAt), 11);
  assert.equal(minutesBetween(queue[0].startsAt, queue[1].startsAt), 60);
  assert.equal(minutesBetween(queue[1].startsAt, queue[2].startsAt), 10);
});

test("behind a build that runs long, a queued job names the one it waits for", async () => {
  await pastJobs();
  await chosen("Pool", running(95), true);
  await chosen("Heron", { createdAt: ago(60) }, false);
  const fresh = await lead({ businessName: "Fresh" });
  await addJob(fresh.id, { createdAt: ago(50) });
  const { queue } = await runnerStatus();
  assert.deepEqual(queue.map((job) => job.after), ["Pool", "Heron"]);
});

test("a job that draws designs isn't late by a whole build's steps", async () => {
  await pastJobs();
  const fresh = await lead({ businessName: "Fresh" });
  await addJob(fresh.id, { ...running(4), step: "3/6 Creating site-fresh" });
  const { current, now } = await runnerStatus();
  assert.equal(current[0].drawing, true);
  assert.equal(minutesBetween(new Date(now), current[0].eta.doneAt), 6);
});

test("a launch and a build don't wait for each other, and a launch has its own length", async () => {
  await pastJobs();
  const past = await lead({ businessName: "Launched" });
  for (const minutes of [6, 7, 9]) await addJob(past.id, { status: "done", kind: "launch", startedAt: ago(600 + minutes), finishedAt: ago(600) });
  await chosen("Pool", running(50), true);
  const live = async (name: string, fields: JobFields) => addJob((await lead({ businessName: name })).id, { kind: "launch", ...fields });
  await live("Bakery", { ...running(3), runnerName: "laptop-launch-1", step: "3/6 Checking the site on the current kit" });
  await live("Florist", { createdAt: ago(1) });
  await chosen("Heron", { createdAt: ago(60) }, false);
  const { current, queue, abandoned, now } = await runnerStatus();
  assert.deepEqual([current.length, abandoned.length], [2, 0]);
  assert.equal(minutesBetween(new Date(now), current.find((job) => job.businessName === "Bakery")!.eta.doneAt), 4);
  assert.deepEqual(queue.map((job) => [job.businessName, minutesBetween(new Date(now), job.startsAt)]), [["Florist", 0], ["Heron", 11]]);
});
