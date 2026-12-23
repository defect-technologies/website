/**
 * A lead is live only once a launch recorded its address, and a bot cannot supply one.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, describe, it, mock } from "node:test";
import { eq } from "drizzle-orm";
import { BOT_STAGES } from "@/lib/bots";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import type { BotKey } from "../db/schema";

mock.module("server-only", {});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../db/client");
const { businesses } = await import("../db/schema");
const { moveStage } = await import("./leads");

const database = await db();
const onboarding = { bot: "onboarding", stages: BOT_STAGES.onboarding } as unknown as BotKey;

async function paidLead(slug: string, siteUrl: string) {
  const [lead] = await database
    .insert(businesses)
    .values({ slug, linkCode: slug, businessName: slug, email: `${slug}@example.com`, stage: "paid", siteUrl, foundDate: "2026-01-01" })
    .returning();
  return lead.id;
}
const stored = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0];

after(closeDatabase);

describe("moving a lead to live", () => {
  it("is refused when the site never launched", async () => {
    const id = await paidLead("unlaunched", "");
    await assert.rejects(moveStage(onboarding, id, { to: "live", siteUrl: "https://elsewhere.example" }), { status: 409 });
    assert.equal((await stored(id)).stage, "paid");
  });

  it("keeps the address the launch recorded", async () => {
    const id = await paidLead("launched", "https://launched.example");
    await moveStage(onboarding, id, { to: "live", siteUrl: "https://elsewhere.example" });
    const lead = await stored(id);
    assert.equal(lead.stage, "live");
    assert.equal(lead.siteUrl, "https://launched.example");
    assert.ok(lead.launchedAt);
  });
});
