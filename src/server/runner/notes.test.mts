/**
 * A note written while a build is queued or running is always built, and a retry keeps what the failed build was asked.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { claim, closeDatabase, fail, jobsOf, lead, leadNow, openFlags, resetQueue, succeed } from "./queueTestSetup.mjs";

after(closeDatabase);
const { CLAUDE_ACTOR, requestPreview, retryBuild } = await import("./jobs");
const { RETRY_NOTE } = await import("@/lib/previewJobs");

beforeEach(resetQueue);

const FIRST = "Make the hours bigger.";
const LATE = "Use their red.";

const times = (text: string, part: string) => text.split(part).length - 1;
const latest = async (businessId: string) => (await jobsOf(businessId)).at(-1)!;
const builtLead = (fields: Record<string, unknown> = {}) => lead({ stage: "preview_built", previewUrl: "https://seen.preview.defect.tech", previewRequestedAt: new Date(), ...fields });

/** A lead with a build in work that has the first note, and the late one added. */
async function lateNote(fields: Record<string, unknown> = {}) {
  const business = await builtLead(fields);
  await requestPreview(business, "one@example.com", FIRST);
  const { job } = await claim();
  const added = await requestPreview(business, "two@example.com", LATE);
  assert.deepEqual([added.created, added.noted], [false, true]);
  return { business, job };
}

test("a note for a build no runner has taken is built with it, once", async () => {
  const business = await builtLead();
  await requestPreview(business, "one@example.com", FIRST);
  await requestPreview(business, "two@example.com", LATE);
  await requestPreview(business, "two@example.com", LATE);
  const [job] = await jobsOf(business.id);
  assert.deepEqual([job.note, job.nextNote, job.requestedBy], [`${FIRST}\n\n${LATE}`, "", "two@example.com"]);
});

test("Claude's note on a founder's queued build is kept, and the build stays the founder's", async () => {
  const founder = "boris@defect.tech";
  process.env.ADMIN_EMAILS = founder;
  const business = await builtLead();
  await requestPreview(business, founder, FIRST);
  await requestPreview(business, CLAUDE_ACTOR, LATE);
  const [job] = await jobsOf(business.id);
  assert.deepEqual([job.note, job.requestedBy], [`${FIRST}\n\n${LATE}`, founder]);
});

test("a note during a build becomes the next job", async () => {
  const { business, job } = await lateNote();
  await succeed(job.id);
  const next = await latest(business.id);
  assert.deepEqual([next.status, next.note, next.requestedBy], ["queued", LATE, "two@example.com"]);
  assert.equal((await jobsOf(business.id)).length, 2);
});

test("when the owner's link still shows the old version, the next job has both rounds", async () => {
  const { business, job } = await lateNote({ stage: "sent" });
  await succeed(job.id);
  assert.equal((await latest(business.id)).note, `${FIRST}\n\n${LATE}`);
});

test("when the build fails, the automatic retry and then a founder's retry have both notes once", async () => {
  const { business, job } = await lateNote();
  await fail(job.id);
  const retry = await latest(business.id);
  assert.equal(retry.note, `${FIRST}\n\n${RETRY_NOTE}\n\n${LATE}`);
  await fail((await claim()).job.id);
  await retryBuild(await leadNow(business.id), "one@example.com");
  const again = await latest(business.id);
  assert.deepEqual([times(again.note, FIRST), times(again.note, LATE), times(again.note, RETRY_NOTE)], [1, 1, 1]);
});

test("a retry adds nothing to a build that is already going", async () => {
  const business = await builtLead();
  await requestPreview(business, "one@example.com", FIRST);
  await retryBuild(business, "one@example.com");
  assert.equal((await latest(business.id)).note, FIRST);
});

test("a retry of a build that didn't fail carries no note", async () => {
  const business = await builtLead();
  await requestPreview(business, "one@example.com", FIRST);
  await succeed((await claim()).job.id);
  await retryBuild(await leadNow(business.id), "one@example.com");
  assert.equal((await latest(business.id)).note, "");
});

test("a note added to the last attempt of a failed build follows the earlier words, marked as a retry", async () => {
  const business = await builtLead();
  await requestPreview(business, "one@example.com", FIRST);
  await fail((await claim()).job.id);
  const { job } = await claim();
  await requestPreview(business, "two@example.com", LATE);
  await fail(job.id);
  assert.equal((await latest(business.id)).note, `${FIRST}\n\n${RETRY_NOTE}\n\n${LATE}`);
});

test("a note during a launch is built after it", async () => {
  const business = await lead({ stage: "paid", paidAt: new Date(), previewUrl: "https://seen.preview.defect.tech" });
  await requestPreview(business, "one@example.com", "", "launch");
  const { job } = await claim();
  await requestPreview(business, "two@example.com", LATE);
  await fail(job.id);
  const next = (await jobsOf(business.id)).find((row) => row.kind === "preview")!;
  assert.deepEqual([next.status, next.note], ["queued", LATE]);
});

test("a warm lead whose build keeps failing gets a card, a cold one doesn't", async () => {
  const failTwice = async (fields: Record<string, unknown>) => {
    const business = await builtLead(fields);
    await requestPreview(business, "auto-queue");
    await fail((await claim()).job.id);
    await fail((await claim()).job.id);
    return business;
  };
  const warm = await failTwice({ stage: "replied" });
  const cold = await failTwice({});
  const carded = (await openFlags()).filter((flag) => flag.topic === "build").map((flag) => flag.businessId);
  assert.ok(carded.includes(warm.id));
  assert.ok(!carded.includes(cold.id));
});
