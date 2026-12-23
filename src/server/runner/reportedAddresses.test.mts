/**
 * A finished job's preview and live addresses are stored only when they are deployments of ours.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const DEPLOYMENTS: Record<string, unknown> = {
  "ours-abc123.vercel.app": { projectId: "prj_previews", name: "defect-previews" },
  "theirs-abc123.vercel.app": { projectId: "prj_other", name: "other" },
};
let vercelDown = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.hostname !== "api.vercel.com") return new Response("", { status: 404 });
  if (vercelDown) return new Response("no", { status: 401 });
  const [, , kind, id] = url.pathname.split("/");
  const site = { name: "site-launching", targets: { production: { alias: ["site-launching.vercel.app"] } } };
  const found = kind === "deployments" ? DEPLOYMENTS[id] : id === "prj_site" ? site : undefined;
  return found ? Response.json(found) : new Response("", { status: 404 });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses } = await import("../db/schema");
const { reportDone } = await import("./api");
const { claimJob, requestPreview } = await import("./jobs");
const database = await db();

beforeEach(() => {
  vercelDown = false;
  Object.assign(process.env, { VERCEL_TOKEN: "test", VERCEL_TEAM_ID: "team", VERCEL_PREVIEW_PROJECT: "defect-previews" });
});

let made = 0;
async function claimed(kind: "preview" | "launch", slug = `lead-${(made += 1)}`) {
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: slug, slug, linkCode: slug, stage: kind === "launch" ? "paid" : "new", previewUrl: kind === "launch" ? "https://seen.vercel.app" : "", paidAt: kind === "launch" ? new Date() : null, launchDomain: `${slug}.example` } as never)
    .returning();
  const { job } = await requestPreview(lead, "test", "", kind);
  await claimJob("runner", job.id);
  const now = async () => (await database.select().from(businesses).where(eq(businesses.id, lead.id)))[0]!;
  return { job, now };
}

const preview = (jobId: string, previewUrl: string) => reportDone(jobId, { status: "done", business: undefined, previewUrl });
const launch = (jobId: string, projectId: string, liveUrl: string) => reportDone(jobId, { status: "done", business: undefined, launch: { projectId, liveUrl, records: [] } });

async function refused(report: Promise<unknown>, status: number, now: () => Promise<{ previewUrl: string; vercelProjectId: string | null }>) {
  const before = await now();
  await assert.rejects(report, { status });
  assert.deepEqual(await now(), before);
}

test("a preview on a foreign host or in another project is refused", async () => {
  const { job, now } = await claimed("preview");
  await refused(preview(job.id, "https://elsewhere.example"), 400, now);
  await refused(preview(job.id, "https://theirs-abc123.vercel.app"), 400, now);
});

test("our previews project and the preview alias domain are accepted", async () => {
  for (const url of ["https://ours-abc123.vercel.app", "https://acme-3f9c2ab.preview.defect.tech"]) {
    const { job, now } = await claimed("preview");
    await preview(job.id, url);
    assert.equal((await now()).previewUrl, url);
  }
});

test("with no previews project named, a preview host is enough", async () => {
  process.env.VERCEL_PREVIEW_PROJECT = "";
  const { job, now } = await claimed("preview");
  await preview(job.id, "https://any-abc123.vercel.app");
  assert.equal((await now()).previewUrl, "https://any-abc123.vercel.app");
});

test("a report is kept for later when Vercel can't be asked", async () => {
  vercelDown = true;
  const { job, now } = await claimed("preview");
  await refused(preview(job.id, "https://ours-abc123.vercel.app"), 502, now);
});

test("a launch is accepted only at its own site project's address", async () => {
  const { job, now } = await claimed("launch", "launching");
  await refused(launch(job.id, "prj_site", "https://elsewhere.vercel.app"), 400, now);
  await refused(launch(job.id, "prj_missing", "https://site-launching.vercel.app"), 400, now);
  await launch(job.id, "prj_site", "https://site-launching.vercel.app");
  assert.equal((await now()).vercelProjectId, "prj_site");
});

test("another site's project is not this site's address", async () => {
  const { job, now } = await claimed("launch", "someone-else");
  await refused(launch(job.id, "prj_site", "https://site-launching.vercel.app"), 400, now);
});
