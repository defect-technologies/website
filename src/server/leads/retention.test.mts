/**
 * Previews are deleted when the policy says: an opted-out business's by the daily job, an old unpaid one only when
 * expiry is on, a client's never. Vercel is faked at fetch.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import type { LeadSource } from "../db/schema";
import { claim, closeDatabase, database, fail, jobsOf, lead, leadNow, openFlags, poll, resetQueue, succeed } from "../runner/queueTestSetup.mjs";

after(closeDatabase);
Object.assign(process.env, { VERCEL_TOKEN: "token", VERCEL_TEAM_ID: "team", VERCEL_PREVIEW_PROJECT: "defect-previews" });

type Fake = { uid: string; url: string; meta?: { lead: string }; projectId?: string; target?: string };
let deployments: Fake[] = [];
let deleted: string[] = [];
let refusing = false;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const projectOf = (deployment: Fake) => deployment.projectId ?? "defect-previews";

mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
  const { pathname } = new URL(input);
  const last = decodeURIComponent(pathname.split("/").at(-1)!);
  if (init?.method === "DELETE") {
    if (refusing) return json({ error: "no" }, 403);
    deleted.push(last);
    return json({});
  }
  if (pathname === "/v7/deployments") return json({ deployments: deployments.filter((deployment) => projectOf(deployment) === "defect-previews") });
  const found = deployments.find((deployment) => deployment.url === last);
  return found ? json({ id: found.uid, projectId: projectOf(found), name: projectOf(found), target: found.target ?? null }) : json({}, 404);
});

const { eq } = await import("drizzle-orm");
const { businesses, clientSites, designBoards, previewJobs } = await import("../db/schema");
const { applyRetention, removePreview } = await import("./retention");
const { optOut } = await import("./businesses");
const { previewsToKeep } = await import("./previewsToKeep");
const { boardsWaiting, countBoardsWaiting } = await import("../boards/store");
const { buildsToday, claimJob, failuresInARow, nextLeadToBuild, requestPreview } = await import("../runner/jobs");

beforeEach(async () => {
  await database.delete(clientSites);
  await resetQueue();
  await database.update(businesses).set({ previewUrl: "" });
  deployments = [];
  deleted = [];
  refusing = false;
  delete process.env.PREVIEW_EXPIRY;
});

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

let made = 0;
/** A lead whose preview the runner built this long ago. */
async function withPreview(days: number, fields: Record<string, unknown> = {}) {
  made += 1;
  const host = `site-${made}.preview.defect.tech`;
  const business = await lead({ stage: "preview_built", previewUrl: `https://${host}`, ...fields });
  await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "one@example.com", status: "done", previewUrl: `https://${host}`, finishedAt: daysAgo(days) });
  deployments.push({ uid: `dpl_${made}`, url: host, meta: { lead: business.slug } });
  return business;
}

test("a 40 day old unpaid preview is deleted with expiry on and kept with it off", async () => {
  const old = await withPreview(40);
  assert.deepEqual((await applyRetention(new Date())).removed, []);

  process.env.PREVIEW_EXPIRY = "1";
  assert.deepEqual((await applyRetention(new Date())).removed, [old.slug]);
  const now = await leadNow(old.id);
  assert.deepEqual([now.previewUrl, now.stage, Boolean(now.previewGoneAt), Boolean(now.previewRequestedAt)], ["", "new", true, true]);
  assert.deepEqual(deleted, [deployments[0].uid]);
  assert.deepEqual(await applyRetention(new Date()), { removed: [], failed: [] });
  assert.equal(await nextLeadToBuild(), null, "a deleted preview is not built again by itself");
});

test("an opted-out preview goes with expiry off, and a client's or a young one never does", async () => {
  const left = await withPreview(1, { stage: "opted_out" });
  await withPreview(40, { stage: "opted_out", paidAt: new Date() });
  const favour = await withPreview(40, { stage: "opted_out" });
  await database.insert(clientSites).values({ slug: favour.slug, ownerEmail: "owner@example.com", url: "https://favour.example", businessId: favour.id, createdBy: "one@example.com" });
  await withPreview(10);
  assert.deepEqual((await applyRetention(new Date())).removed, [left.slug]);

  process.env.PREVIEW_EXPIRY = "1";
  assert.deepEqual((await applyRetention(new Date())).removed, []);
  assert.deepEqual(await removePreview(await leadNow(favour.id), "one@example.com", "test"), { ok: false, error: "They're a client, so their preview stays." });
});

test("a refusal from Vercel changes nothing, and the other previews are still tried", async () => {
  const first = await withPreview(1, { stage: "opted_out" });
  await withPreview(1, { stage: "opted_out" });
  refusing = true;
  const result = await applyRetention(new Date());
  assert.equal(result.failed.length, 2);
  assert.deepEqual(await leadNow(first.id), first);
});

test("only preview deployments of the previews project are deleted", async () => {
  const business = await withPreview(1, { stage: "opted_out" });
  deployments.push(
    { uid: "dpl_older", url: "older.vercel.app", meta: { lead: business.slug } },
    { uid: "dpl_placeholder", url: "placeholder.vercel.app", meta: { lead: business.slug }, target: "production" },
    { uid: "dpl_client", url: "client.vercel.app", projectId: "site-acme" },
  );
  await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "one@example.com", status: "done", previewUrl: "https://client.vercel.app" });
  await applyRetention(new Date());
  assert.deepEqual(deleted.sort(), [deployments[0].uid, "dpl_older"].sort());
});

test("without Vercel settings nothing is deleted and the founder is told why", async () => {
  const business = await withPreview(1);
  delete process.env.VERCEL_TOKEN;
  const removal = await removePreview(business, "one@example.com", "test");
  process.env.VERCEL_TOKEN = "token";
  assert.match(removal.ok ? "" : removal.error, /VERCEL_TOKEN/);
  assert.equal((await leadNow(business.id)).previewUrl, business.previewUrl);
});

test("the engine's cleanup no longer protects a removed lead's builds", async () => {
  const business = await withPreview(1, { stage: "opted_out" });
  assert.deepEqual(await previewsToKeep(), [business.previewUrl]);
  await applyRetention(new Date());
  assert.deepEqual(await previewsToKeep(), []);
});

const contactOf = (business: { id: string; email: string; website: string; placeId: string | null; source: LeadSource }) => ({ id: business.id, email: business.email, website: business.website, placeId: business.placeId, source: business.source });

test("opting out cancels the queued build, which counts as neither a failure nor a build", async () => {
  const business = await lead();
  await requestPreview(business, "one@example.com");
  await optOut(contactOf(business), "test");
  const [job] = await jobsOf(business.id);
  assert.deepEqual([job.status, job.step], ["failed", "Cancelled: they opted out"]);
  assert.equal(await failuresInARow(business.id), 0);
  assert.equal(await buildsToday(), 0);
});

test("a job queued for an opted-out business is not claimed, unless they had paid", async () => {
  const gone = await lead({ stage: "opted_out" });
  const { job } = await requestPreview(gone, "one@example.com");
  assert.equal(((await poll()) as Response).status, 204);
  await applyRetention(new Date());
  assert.equal((await jobsOf(gone.id))[0].status, "failed", "the daily job cancels it");
  assert.notEqual(await claimJob("runner-1", job.id), job);

  const client = await lead({ stage: "opted_out", paidAt: new Date() });
  await requestPreview(client, "one@example.com");
  assert.equal((await claim()).lead.id, client.id);
});

test("a build that ends after the opt-out stores the link and does nothing else", async () => {
  const business = await lead();
  await requestPreview(business, "one@example.com");
  const { job } = await claim();
  await database.update(businesses).set({ stage: "opted_out" }).where(eq(businesses.id, business.id));
  await succeed(job.id, "https://late.preview.defect.tech");
  const now = await leadNow(business.id);
  assert.deepEqual([now.previewUrl, now.stage], ["https://late.preview.defect.tech", "opted_out"]);
  assert.equal((await jobsOf(business.id))[0].status, "done");
  assert.deepEqual(await openFlags(), []);
});

test("a failed build of an opted-out business is not tried again", async () => {
  const business = await lead();
  await requestPreview(business, "one@example.com");
  const { job } = await claim();
  await database.update(businesses).set({ stage: "opted_out" }).where(eq(businesses.id, business.id));
  await fail(job.id);
  assert.equal((await jobsOf(business.id)).length, 1);
});

test("an opted-out business's designs are not offered for a choice", async () => {
  const business = await lead();
  const [job] = await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "one@example.com", status: "done" }).returning();
  await database.insert(designBoards).values({ businessId: business.id, jobId: job.id, options: [] });
  assert.equal(await countBoardsWaiting(), 1);
  await optOut(contactOf(business), "test");
  assert.equal(await countBoardsWaiting(), 0);
  assert.deepEqual(await boardsWaiting(), []);
});

test("a newer build held for a founder keeps the older link from expiring", async () => {
  const business = await withPreview(40, { stage: "sent" });
  await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "one@example.com", status: "done", previewUrl: "https://held.preview.defect.tech", finishedAt: daysAgo(1) });
  process.env.PREVIEW_EXPIRY = "1";
  assert.deepEqual((await applyRetention(new Date())).removed, []);
});

test("an opted-out preview built by hand at our alias is deleted, and a founder's own link is not", async () => {
  const byHand = await lead({ stage: "opted_out", previewUrl: "https://by-hand.preview.defect.tech" });
  await lead({ stage: "opted_out", previewUrl: "https://preview.defect.tech.elsewhere.example" });
  assert.deepEqual((await applyRetention(new Date())).removed, [byHand.slug]);
});

test("a note saved on a job of an opted-out business queues nothing when the job ends", async () => {
  for (const end of [succeed, fail]) {
    const business = await lead();
    await requestPreview(business, "one@example.com");
    const { job } = await claim();
    await requestPreview(business, "one@example.com", "Use the blue logo.");
    await database.update(businesses).set({ stage: "opted_out" }).where(eq(businesses.id, business.id));
    await end(job.id);
    assert.equal((await jobsOf(business.id)).length, 1);
  }
});
