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
const { brandFiles, businesses, messages } = await import("../db/schema");
const { leadDetail, listLeads, moveStage } = await import("./leads");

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

describe("finding work", () => {
  const mail = (businessId: string, direction: "in" | "out", minutes: number, kind: "inbound" | "reply" | "automatic") =>
    database.insert(messages).values({ businessId, direction, kind, fromAddress: "a@example.com", toAddress: "b@example.com", body: "Hi", at: new Date(Date.now() - minutes * 60_000) });

  it("lists only the leads whose latest email from a person is theirs", async () => {
    const waiting = await paidLead("waiting", "");
    const answered = await paidLead("answered", "");
    await mail(waiting, "in", 30, "inbound");
    await mail(waiting, "out", 40, "reply");
    await mail(answered, "in", 30, "inbound");
    await mail(answered, "out", 20, "reply");
    await mail(answered, "in", 10, "automatic");
    const { leads } = await listLeads(onboarding, { waiting: true });
    assert.deepEqual(leads.map((lead) => lead.slug), ["waiting"]);
  });

  it("shows a lead's brand files and the files on each email", async () => {
    const id = await paidLead("photos", "");
    await database.insert(brandFiles).values({ businessId: id, url: "https://store.example/a.png", name: "a.png", contentType: "image/png", size: 1, addedBy: "mail sync" });
    await mail(id, "in", 5, "inbound");
    const detail = await leadDetail(onboarding, id);
    assert.deepEqual(detail.files.map(({ name, url }) => ({ name, url })), [{ name: "a.png", url: "https://store.example/a.png" }]);
    assert.deepEqual(detail.messages.map((message) => [message.attachments, message.senderCheck]), [[[], ""]]);
  });
});
