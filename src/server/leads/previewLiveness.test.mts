/**
 * What happens when Vercel no longer has a lead's preview: a lead nobody emailed starts over, an emailed one raises a
 * founder flag, no email links to it, and a new build gives the lead its link back.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/, with the preview addresses stood in for.
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: () => undefined }) } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

/** What each preview address answers, by host. A host not listed doesn't answer at all. */
const answers = new Map<string, { status: number; error?: string }>();
globalThis.fetch = (async (input: string | URL) => {
  const answer = answers.get(new URL(String(input)).host);
  if (!answer) throw new Error("fetch failed");
  return new Response(null, { status: answer.status, headers: answer.error ? { "x-vercel-error": answer.error } : {} });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, designBoards, flags, previewJobs, spotChecks } = await import("../db/schema");
const { sweepPreviews } = await import("./previewLiveness");
const { previewsToKeep } = await import("./previewsToKeep");
const { nextLeadToBuild } = await import("../runner/jobs");
const { reportDone } = await import("../runner/api");
const { outreachQueue } = await import("../outreach/queue");
const database = await db();

let made = 0;

async function leadWithPreview(fields: Record<string, unknown> = {}) {
  made += 1;
  const previewUrl = `https://lead-${made}.vercel.app`;
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: `Lead ${made}`, slug: `gone-${made}`, linkCode: `gone${made}code`, website: `https://lead-${made}.example`, email: `owner@lead-${made}.example`, stage: "preview_built", previewUrl, previewBuiltAt: new Date(), previewRequestedAt: new Date(), priceArm: 59, problemSummary: "the site is slow", ...fields } as never)
    .returning();
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "auto-queue", status: "done", previewUrl, finishedAt: new Date() });
  return lead;
}

const hostOf = (url: string) => new URL(url).host;
const reread = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0];

beforeEach(async () => {
  answers.clear();
  await database.delete(flags);
  await database.delete(designBoards);
  await database.delete(spotChecks);
  await database.delete(previewJobs);
  await database.update(businesses).set({ stage: "lost", previewUrl: "" });
});

test("an unsent lead whose preview Vercel deleted goes back to New, and the runner builds it again", async () => {
  const lead = await leadWithPreview();
  answers.set(hostOf(lead.previewUrl), { status: 410, error: "DEPLOYMENT_DELETED" });
  const result = await sweepPreviews("preview check");
  assert.deepEqual(result.gone, [lead.businessName]);
  const after = await reread(lead.id);
  assert.equal(after.stage, "new");
  assert.equal(after.previewUrl, "");
  assert.equal(after.previewRequestedAt, null);
  assert.ok(after.previewGoneAt);
  assert.equal((await nextLeadToBuild())?.id, lead.id, "a fresh build picks it up");
  assert.equal((await database.select().from(flags)).length, 0, "nobody saw it, so no founder is asked");
});

test("an unsent lead with boards waiting keeps them, and is not built again behind them", async () => {
  const lead = await leadWithPreview();
  const [job] = await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "auto-queue", status: "done" }).returning();
  await database.insert(designBoards).values({ businessId: lead.id, jobId: job.id, options: [], pick: null } as never);
  answers.set(hostOf(lead.previewUrl), { status: 404, error: "DEPLOYMENT_NOT_FOUND" });
  await sweepPreviews("preview check");
  const after = await reread(lead.id);
  assert.equal(after.stage, "new");
  assert.ok(after.previewRequestedAt, "its boards carry it on");
  assert.equal(await nextLeadToBuild(), null);
});

test("an emailed lead's gone preview raises a founder flag, and its follow-up can't go out", async () => {
  const lead = await leadWithPreview({ stage: "sent", firstSentAt: new Date(Date.now() - 30 * 86_400_000) });
  answers.set(hostOf(lead.previewUrl), { status: 410, error: "DEPLOYMENT_DELETED" });
  await sweepPreviews("preview check");
  const after = await reread(lead.id);
  assert.equal(after.stage, "sent", "the owner has the link, so a founder decides");
  assert.equal(after.previewUrl, lead.previewUrl);
  assert.ok(after.previewGoneAt);
  const [flag] = await database.select().from(flags);
  assert.equal(flag.headline, `${lead.businessName}'s preview link opens nothing`);
  assert.equal(flag.topic, "build");
  const followUp = (await outreachQueue()).followUps.find((item) => item.business.id === lead.id);
  assert.match(followUp?.blockers[0] ?? "", /This preview is gone from Vercel/);
});

test("a preview that doesn't answer is left alone, and checked again next time", async () => {
  const lead = await leadWithPreview();
  const result = await sweepPreviews("preview check");
  assert.equal(result.unreachable, 1);
  const after = await reread(lead.id);
  assert.equal(after.previewUrl, lead.previewUrl);
  assert.equal(after.previewGoneAt, null);
  assert.ok(after.previewCheckedAt);
});

test("a new build gives an emailed lead whose preview is gone its link back at once and closes the flag", async () => {
  const lead = await leadWithPreview({ stage: "clicked", firstSentAt: new Date() });
  answers.set(hostOf(lead.previewUrl), { status: 410 });
  await sweepPreviews("preview check");
  const [job] = await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "brendan@g.studio", status: "running", note: "Build it again." }).returning();
  await reportDone(job.id, { status: "done", business: undefined, previewUrl: "https://lead-new.vercel.app", kitVersion: "0.17.7" } as never);
  const after = await reread(lead.id);
  assert.equal(after.previewUrl, "https://lead-new.vercel.app", "not held behind the owner's dead preview");
  assert.equal(after.previewGoneAt, null);
  assert.deepEqual((await database.select().from(flags)).map((flag) => flag.status), ["closed"]);
  const [done] = await database.select().from(previewJobs).where(eq(previewJobs.id, job.id));
  assert.equal(done.kitVersion, "0.17.7");
});

test("the cleanup keeps every preview a lead uses, and a new one that waits for a founder", async () => {
  const shown = await leadWithPreview({ stage: "sent", firstSentAt: new Date() });
  await database.insert(previewJobs).values({ businessId: shown.id, requestedBy: "brendan@g.studio", status: "done", previewUrl: "https://held.vercel.app", finishedAt: new Date(Date.now() + 1000) });
  const keep = await previewsToKeep();
  assert.ok(keep.includes(shown.previewUrl));
  assert.ok(keep.includes("https://held.vercel.app"));
});
