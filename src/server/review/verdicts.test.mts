import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, previewJobs } = await import("../db/schema");
const { approveReview } = await import("./verdicts");
const database = await db();

let made = 0;
async function heldLead(jobStatus: "queued" | "failed") {
  made += 1;
  const previewUrl = `https://held-${made}.vercel.app`;
  const [lead] = await database.insert(businesses).values({ businessName: `Held ${made}`, slug: `held-${made}`, linkCode: `held-${made}`, previewUrl }).returning();
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "brendan@g.studio", status: jobStatus, note: "Fix the header." });
  return { lead, input: { businessId: lead.id, previewUrl, notes: [] } };
}

const stageOf = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0].stage;

test("a preview that is rebuilding can't be approved from an old tab", async () => {
  const { lead, input } = await heldLead("queued");
  assert.deepEqual(await approveReview("brendan@g.studio", input), { ok: false, message: "This preview is rebuilding. Approve the new one when it's ready." });
  assert.equal(await stageOf(lead.id), "new");
});

test("after a repair failed, the preview that is left can still be approved", async () => {
  const { lead, input } = await heldLead("failed");
  assert.equal((await approveReview("brendan@g.studio", input)).ok, true);
  assert.equal(await stageOf(lead.id), "preview_built");
});
