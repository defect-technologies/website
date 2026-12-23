/**
 * A launch and a publish ship the design the owner saw, and nothing newer they haven't said yes to. A live client
 * stays live when a relaunch fails.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { dnsAnswer, isDnsLookup, type Zone } from "../integrations/dnsStandIn";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";
process.env.SITE_URL = "https://defect.tech";

const SEEN = "https://acme-seen.vercel.app";
const REBUILT = "https://acme-rebuilt.vercel.app";
const LIVE = "https://acme-live.vercel.app";

let zone: Zone = {};
let editorCalls: { url: string; action: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (isDnsLookup(url)) return dnsAnswer(url, zone);
  if (url.pathname !== "/edit/api") return new Response("", { status: 404 });
  editorCalls.push({ url: url.origin, action: JSON.parse(String(init?.body)).action });
  return Response.json({ ok: true, message: "Done.", proposed: {} });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, flags, messages, previewJobs } = await import("../db/schema");
const { publishChanges, readContent, reviewLink, buildAndLaunchState, PublishBody } = await import("./sites");
const { checkBody } = await import("./reply");
const { claimNext, reportDone } = await import("../runner/api");
const { requestPreview } = await import("../runner/jobs");
const { saveLaunchedSite } = await import("../sites/clientSites");
const database = await db();

const key = { bot: "client_care", stages: ["live", "paid", "sent"] } as never;
let made = 0;

async function launchedLead() {
  made += 1;
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: "Acme", slug: `acme-${made}`, linkCode: `acme-${made}`, stage: "live", previewUrl: SEEN, ownerEmail: "owner@acme.example", paidAt: new Date(), launchedAt: new Date(), siteUrl: "https://acme.example" } as never)
    .returning();
  await database.insert(previewJobs).values({
    businessId: lead.id,
    requestedBy: "test",
    kind: "launch",
    status: "done",
    result: { projectId: "prj", liveUrl: LIVE, records: [], approvedPreview: SEEN },
    finishedAt: new Date(Date.now() - 60_000),
  });
  await saveLaunchedSite({ slug: lead.slug, ownerEmail: "owner@acme.example", url: "https://acme.example", businessId: lead.id, createdBy: "test" });
  return lead;
}

const leadNow = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0]!;
const launchJobs = async (id: string) => (await database.select().from(previewJobs).where(eq(previewJobs.businessId, id))).filter((job) => job.kind === "launch" && job.status !== "done");

async function showOwner(id: string, previewUrl: string) {
  await database.update(businesses).set({ previewUrl }).where(eq(businesses.id, id));
}

/** We emailed the owner about what waits, and they wrote back. */
async function ownerAgrees({ id: businessId, linkCode }: { id: string; linkCode: string }) {
  const shared = { businessId, subject: "Your changes" };
  await database.insert(messages).values([
    { ...shared, body: `See it here: https://defect.tech/p/${linkCode}`, direction: "out", kind: "reply", fromAddress: "hello@defect.tech", toAddress: "owner@acme.example", at: new Date(Date.now() + 1000) },
    { ...shared, body: "Looks good.", direction: "in", kind: "inbound", fromAddress: "owner@acme.example", toAddress: "hello@defect.tech", at: new Date(Date.now() + 2000) },
  ]);
}

beforeEach(async () => {
  editorCalls = [];
  zone = {};
  await database.delete(previewJobs);
});

test("publishing content after a design rebuild does not relaunch the design", async () => {
  const lead = await launchedLead();
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", status: "done", previewUrl: REBUILT, finishedAt: new Date() });
  const answer = await publishChanges(key, lead.id, PublishBody.parse(null));
  assert.equal(answer.relaunching, false);
  assert.deepEqual(await launchJobs(lead.id), []);
});

test("the approved preview is relaunched when the bot names it", async () => {
  const lead = await launchedLead();
  await showOwner(lead.id, REBUILT);
  const reminded = await publishChanges(key, lead.id, {});
  assert.match(reminded.message, /new design is not live/);
  await assert.rejects(publishChanges(key, lead.id, { approvedPreview: REBUILT }), { status: 409 });
  await ownerAgrees(lead);
  const answer = await publishChanges(key, lead.id, { approvedPreview: REBUILT });
  assert.equal(answer.relaunching, true);
  assert.equal((await launchJobs(lead.id)).length, 1);
});

test("an approval of a preview that changed since is refused before anything is applied", async () => {
  const lead = await launchedLead();
  await showOwner(lead.id, REBUILT);
  await assert.rejects(publishChanges(key, lead.id, { approvedPreview: SEEN }), { status: 409 });
  await requestPreview(await leadNow(lead.id), "test", "Change the hours.");
  await assert.rejects(publishChanges(key, lead.id, { approvedPreview: REBUILT }), { status: 409 });
  assert.deepEqual(editorCalls, []);
});

test("a new preview shows as held until a founder releases it", async () => {
  const lead = await launchedLead();
  const { job } = await requestPreview(lead, "test", "Change the hours.");
  await database.update(previewJobs).set({ status: "claimed" }).where(eq(previewJobs.id, job.id));
  await reportDone(job.id, { status: "done", business: undefined, previewUrl: REBUILT } as never);
  assert.equal((await buildAndLaunchState(await leadNow(lead.id))).previewBuild?.held, true);
  await showOwner(lead.id, REBUILT);
  assert.equal((await buildAndLaunchState(await leadNow(lead.id))).previewBuild?.held, false);
});

test("a launch ships the preview the owner had when it was queued", async () => {
  const lead = await launchedLead();
  await requestPreview(lead, "test", "", "launch");
  await showOwner(lead.id, REBUILT);
  const claim = (await claimNext({ name: "runner" } as never, new Request("https://defect.tech/api/runner/next?can=launch"))) as { job: { id: string }; launch: { previewUrl: string } };
  assert.equal(claim.launch.previewUrl, SEEN);
  await reportDone(claim.job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: LIVE, records: [], notes: ["Kept the owner's hours."] } } as never);
  const [done] = await database.select().from(previewJobs).where(eq(previewJobs.id, claim.job.id));
  assert.equal((done.result as { approvedPreview: string }).approvedPreview, SEEN);
  const cards = await database.select().from(flags).where(eq(flags.businessId, lead.id));
  const noted = cards.find((card) => card.details.includes("Kept the owner's hours."));
  assert.equal(noted?.topic, "launch");
  assert.equal(noted?.status, "open");
});

test("a failed relaunch leaves the live site readable, with a review link on defect.tech", async () => {
  const lead = await launchedLead();
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", kind: "launch", status: "failed", finishedAt: new Date() });
  await readContent(key, lead.id);
  assert.deepEqual(editorCalls, [{ url: LIVE, action: "read" }]);
  const { url } = await reviewLink(key, lead.id);
  assert.match(url, new RegExp(`^https://defect\\.tech/review/${lead.slug}\\?token=`));
  checkBody(`Look over your changes: ${url}`);
  const state = await buildAndLaunchState(await leadNow(lead.id));
  assert.deepEqual([state.launch?.status, state.launch?.liveUrl], ["failed", LIVE]);

  const { GET } = await import("@/app/review/[slug]/route");
  const opened = await GET(new Request(url), { params: Promise.resolve({ slug: lead.slug }) });
  assert.equal(new URL(opened.headers.get("location")!).origin, LIVE);
  assert.equal(opened.headers.get("referrer-policy"), "no-referrer");
});

test("a site launched without a recorded preview is reminded only about a preview built since", async () => {
  const lead = await launchedLead();
  const launched = new Date(Date.now() - 60_000);
  await database.update(previewJobs).set({ result: { projectId: "prj", liveUrl: LIVE, records: [] } }).where(eq(previewJobs.businessId, lead.id));
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", status: "done", previewUrl: SEEN, finishedAt: new Date(launched.getTime() - 60_000) });
  assert.doesNotMatch((await publishChanges(key, lead.id, {})).message, /new design/);
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", status: "done", previewUrl: REBUILT, finishedAt: new Date() });
  await showOwner(lead.id, REBUILT);
  assert.match((await publishChanges(key, lead.id, {})).message, /new design is not live/);
});
