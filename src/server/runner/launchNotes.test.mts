/**
 * A finished launch puts what it noted in front of a founder, and a failed one says who can fix it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { and, eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, flags } = await import("../db/schema");
const { raiseFlag } = await import("../bots/flags");
const { reportDone } = await import("./api");
const { claimJob, requestPreview } = await import("./jobs");
const { diagnose } = await import("./diagnose");
const database = await db();

async function launchWith(slug: string, notes?: string[]) {
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: slug, slug, linkCode: slug, stage: "paid", previewUrl: `https://${slug}.vercel.app`, paidAt: new Date(), launchDomain: `${slug}.example` } as never)
    .returning();
  await raiseFlag("runner", lead.id, { headline: "An earlier launch failed", needs: "fix", ask: "Retry it.", fixer: "either", topic: "launch", urgent: false, options: [], details: "" });
  const { job } = await requestPreview(lead, "test", "", "launch");
  await claimJob("runner", job.id);
  await reportDone(job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: `https://${slug}.vercel.app`, records: [], notes } } as never);
  return database.select().from(flags).where(and(eq(flags.businessId, lead.id), eq(flags.topic, "launch"), eq(flags.status, "open")));
}

test("a launch with notes leaves one open card with them, in place of the old one", async () => {
  const open = await launchWith("noted", ["Kept the owner's hours.", "Kept the owner's photo."]);
  assert.deepEqual(open.map((card) => card.headline), ["noted: check the relaunched site"]);
  assert.match(open[0].details, /hours\.\nKept the owner's photo\./);
});

test("a launch without notes leaves no card", async () => {
  assert.deepEqual(await launchWith("quiet"), []);
});

test("the two launch failures we know are explained", () => {
  assert.equal(diagnose("error: the version the owner approved is not in the repository", "launch").fixer, "either");
  assert.match(diagnose("error: couldn't run on this machine", "launch").ask, /couldn't run on the build computer/);
});
