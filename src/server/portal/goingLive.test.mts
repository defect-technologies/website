/**
 * What the owner's launch checklist is told: whether their launch waits its turn, and nothing once they cancel early.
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
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, previewJobs } = await import("../db/schema");
const { openPortal, portalSitesFor } = await import("../sites/clientSites");
const { requestPreview } = await import("../runner/jobs");
const { goingLiveFor } = await import("./goingLive");
const database = await db();

const [lead] = await database
  .insert(businesses)
  .values({ businessName: "Bakery", slug: "bakery", linkCode: "bakery", previewUrl: "https://bakery.vercel.app", paidAt: new Date() } as never)
  .returning();
await openPortal(lead, "owner@bakery.example", "test");
const checklist = async () => goingLiveFor((await portalSitesFor("owner@bakery.example"))[0]);

test("a queued launch waits for other launches, and never for a build", async () => {
  await requestPreview(lead, "test", "", "launch");
  assert.equal((await checklist())?.launchQueuedBehind, false);
  const running = async (slug: string, kind: "preview" | "launch") => {
    const [other] = await database.insert(businesses).values({ businessName: slug, slug, linkCode: slug } as never).returning();
    await database.insert(previewJobs).values({ businessId: other.id, requestedBy: "test", status: "running", kind });
  };
  await running("garage", "preview");
  await running("florist", "preview");
  await running("dentist", "launch");
  assert.equal((await checklist())?.launchQueuedBehind, false);
  await running("tailor", "launch");
  assert.equal((await checklist())?.launchQueuedBehind, true);
});

test("a client who cancelled before the launch has no checklist", async () => {
  await database.update(businesses).set({ cancelledAt: new Date() }).where(eq(businesses.id, lead.id));
  assert.equal(await checklist(), null);
});
