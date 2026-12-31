/**
 * A paid client's site is got ready ahead of time, so their approval puts it live at once.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { closeDatabase, database, fail, jobsOf, lead, leadNow, openFlags, resetQueue, succeed } from "./queueTestSetup.mjs";

let siteOpens = true;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  const isSite = new URL(String(input)).hostname.endsWith(".vercel.app");
  return new Response("", { status: isSite && siteOpens ? 200 : 404 });
}) as typeof fetch;
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});

const { eq } = await import("drizzle-orm");
const { businesses, previewJobs } = await import("../db/schema");
const { claimNext, reportDone } = await import("./api");
const { goLive } = await import("./goLive");
const { removeQueuedLaunch, requestPreview } = await import("./jobs");
const { goingLiveFor } = await import("../portal/goingLive");
const { portalSitesFor, openPortal } = await import("../sites/clientSites");

beforeEach(async () => {
  siteOpens = true;
  await resetQueue();
});

const PREVIEW = "https://ready-abc.preview.defect.tech";
const paidLead = (fields = {}) => lead({ previewUrl: PREVIEW, stage: "paid", paidAt: new Date(), launchDomain: "ready.example", ...fields });

type Claim = { job: { id: string; kind: string }; lead: { id: string }; launch: { domain: string; previewUrl: string } };
async function askToLaunch(runner = "runner-launch-1"): Promise<Claim | null> {
  const answer = await claimNext({ name: runner } as never, new Request(`https://defect.tech/api/runner/next?runner=${runner}&can=launch&only=launch`));
  return answer instanceof Response ? null : (answer as Claim);
}
const LAUNCH = { projectId: "prj", liveUrl: "https://site-ready.vercel.app", records: [{ host: "ready.example", type: "A" as const, name: "@", value: "76.76.21.21" }] };
const launched = (jobId: string) => reportDone(jobId, { status: "done", business: undefined, launch: LAUNCH });

async function readyLead() {
  const client = await paidLead();
  await launched((await askToLaunch())!.job.id);
  return client;
}

test("the runner gets a paid client's site ready once, and the client isn't live", async () => {
  const client = await paidLead();
  const claim = await askToLaunch();
  assert.deepEqual([claim?.lead.id, claim?.job.kind, claim?.launch.domain, claim?.launch.previewUrl], [client.id, "launch", "ready.example", PREVIEW]);
  await launched(claim!.job.id);
  const now = await leadNow(client.id);
  assert.deepEqual([now.launchedAt, now.siteUrl, now.vercelProjectId], [null, "", ""]);
  assert.equal(await askToLaunch(), null);
});

test("nobody who hasn't paid, has cancelled or has no preview is got ready", async () => {
  await lead({ previewUrl: PREVIEW, stage: "clicked" });
  await paidLead({ cancelledAt: new Date() });
  await paidLead({ previewUrl: "" });
  assert.equal(await askToLaunch(), null);
});

test("approving a ready site puts it live with no runner", async () => {
  const client = await readyLead();
  await goLive(await leadNow(client.id), "owner@ready.example");
  const now = await leadNow(client.id);
  assert.ok(now.launchedAt);
  assert.deepEqual([now.siteUrl, now.vercelProjectId], ["https://ready.example", "prj"]);
  const [job, ...others] = await jobsOf(client.id);
  assert.deepEqual([job.kind, job.status, job.requestedBy, others.length], ["launch", "done", "owner@ready.example", 0]);
  assert.equal((job.result as { approvedPreview: string }).approvedPreview, PREVIEW);
  assert.equal(await askToLaunch(), null);
});

test("two presses at once launch the site once", async () => {
  const client = await readyLead();
  const now = await leadNow(client.id);
  await Promise.all([goLive(now, "owner"), goLive(now, "owner")]);
  assert.ok((await leadNow(client.id)).launchedAt);
  assert.equal((await jobsOf(client.id)).filter((job) => job.status === "done").length, 1);
});

test("a ready site that doesn't open is launched by the runner in full", async () => {
  const client = await readyLead();
  siteOpens = false;
  await goLive(await leadNow(client.id), "owner");
  assert.equal((await leadNow(client.id)).launchedAt, null);
  assert.equal((await askToLaunch())?.lead.id, client.id);
});

test("a newer preview or another domain is got ready again, and the old one never goes live", async () => {
  const client = await readyLead();
  for (const change of [{ previewUrl: "https://newer-abc.preview.defect.tech" }, { launchDomain: "other.example" }]) {
    await database.update(businesses).set(change).where(eq(businesses.id, client.id));
    const claim = await askToLaunch();
    assert.equal(claim?.lead.id, client.id);
    await launched(claim!.job.id);
  }
  await database.update(businesses).set({ previewUrl: "https://newest-abc.preview.defect.tech" }).where(eq(businesses.id, client.id));
  const { job } = await goLive(await leadNow(client.id), "owner");
  assert.deepEqual([job.kind, job.status], ["launch", "queued"]);
  assert.equal((await leadNow(client.id)).launchedAt, null);
});

test("approving while the runner gets the site ready makes that work the launch", async () => {
  const client = await paidLead();
  const claim = await askToLaunch();
  const { job } = await goLive(await leadNow(client.id), "owner");
  assert.deepEqual([job.id, job.kind], [claim!.job.id, "launch"]);
  await launched(claim!.job.id);
  assert.ok((await leadNow(client.id)).launchedAt);
});

test("a site that fails its check is tried once, told to founders, and launched only in full", async () => {
  const client = await paidLead();
  await fail((await askToLaunch())!.job.id);
  assert.match((await openFlags())[0].headline, /isn't ready to go live/);
  assert.equal(await askToLaunch(), null);
  assert.equal((await goLive(await leadNow(client.id), "owner")).job.status, "queued");
});

test("a client's launch goes before getting another ready", async () => {
  await paidLead();
  const waiting = await paidLead({ launchDomain: "waiting.example" });
  await requestPreview(waiting, "owner", "", "launch");
  assert.equal((await askToLaunch())?.lead.id, waiting.id);
});

test("changes asked for while the site is got ready are built after it", async () => {
  const client = await paidLead();
  const claim = await askToLaunch();
  await requestPreview(client, "bot:onboarding", "Change the phone number.");
  await launched(claim!.job.id);
  const queued = (await jobsOf(client.id)).find((job) => job.status === "queued");
  assert.deepEqual([queued?.kind, queued?.note], ["preview", "Change the phone number."]);
  await database.update(previewJobs).set({ status: "running" }).where(eq(previewJobs.id, queued!.id));
  await succeed(queued!.id, "https://changed-abc.preview.defect.tech");
});

test("the owner can't approve while an older version is got ready, and sees nothing of the work otherwise", async () => {
  const client = await paidLead({ ownerEmail: "owner@ready.example" });
  await openPortal(client, "owner@ready.example", "test");
  await askToLaunch();
  const checklist = async () => (await goingLiveFor((await portalSitesFor("owner@ready.example"))[0]))!;
  assert.deepEqual([(await checklist()).makingChanges, (await checklist()).steps.changes], [false, "current"]);
  await database.update(businesses).set({ previewUrl: "https://newer-abc.preview.defect.tech" }).where(eq(businesses.id, client.id));
  assert.equal((await checklist()).makingChanges, true);
});

test("a launch taken out of the queue leaves no launch, so the client can ask for it again", async () => {
  const client = await paidLead();
  const { job } = await requestPreview(client, "owner@ready.example", "", "launch");
  assert.equal((await removeQueuedLaunch(job.id))?.id, job.id);
  assert.deepEqual(await jobsOf(client.id), []);
  assert.equal((await goLive(client, "owner@ready.example")).created, true);
});

test("only a launch that no runner has can be taken out of the queue", async () => {
  const build = await requestPreview(await lead({}), "founder@defect.tech");
  assert.equal(await removeQueuedLaunch(build.job.id), null);
  const { job } = await requestPreview(await paidLead(), "owner@ready.example", "", "launch");
  await askToLaunch();
  assert.equal(await removeQueuedLaunch(job.id), null);
});
