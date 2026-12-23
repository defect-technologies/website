import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
mock.module("server-only", {});
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });

after(await startEmptyTestDatabase());
const { db } = await import("./db/client");
const { businesses, messages } = await import("./db/schema");
const { saveOutreachSettings } = await import("./settings");
const { DEFAULT_SETTINGS } = await import("../lib/emailTemplate");
const { laneItems } = await import("./today");
const { pipeline } = await import("./pipeline");

test("with auto-send off, a due follow-up counts the same on Today and in Pipeline", async () => {
  await saveOutreachSettings({ ...DEFAULT_SETTINGS, mailingAddress: "1 Main St", autoSend: false }, "test");
  const database = await db();
  const longAgo = new Date(Date.now() - 30 * 86_400_000);
  const [business] = await database
    .insert(businesses)
    .values({ slug: "due", linkCode: "due-code", businessName: "Due Bakery", email: "owner@shop.example", stage: "sent", firstSentAt: longAgo, previewUrl: "https://due.vercel.app", priceArm: 59 })
    .returning();
  await database.insert(messages).values({ businessId: business.id, direction: "out", kind: "first", fromAddress: "a@x.example", toAddress: business.email, body: "Hi", at: longAgo });

  const inLane = await laneItems("emails");
  const inPipeline = (await pipeline()).rows.filter((row) => ["send_blocked", "send_manual", "emailed_follow_up_due"].includes(row.place.cause));
  assert.equal(inLane.length, 1);
  assert.equal(inPipeline.length, 1);
  assert.equal(inPipeline[0].place.cause, "emailed_follow_up_due");
});

test("with auto-send on, a due follow-up only a founder can send still shows in both", async () => {
  await saveOutreachSettings({ ...DEFAULT_SETTINGS, mailingAddress: "1 Main St", autoSend: true }, "test");
  await (await db()).update(businesses).set({ founderAnswers: true });

  const inLane = await laneItems("emails");
  const inPipeline = (await pipeline()).rows.filter((row) => row.place.cause === "emailed_follow_up_due");
  assert.equal(inLane.length, 1);
  assert.equal(inPipeline.length, 1);
});
