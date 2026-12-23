import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
mock.module("server-only", {});
mock.module("../mail/outbox", { namedExports: { deliver: async () => ({}), deliverCold: async () => ({}) } });
mock.module("../onboarding/welcome", { namedExports: { STUDIO_INBOX: "hello@defect.tech", STUDIO_NAME: "Defect Technologies", studioMailboxId: async () => null } });

after(await startEmptyTestDatabase());
const { db } = await import("../db/client");
const { inboundRequests } = await import("../db/schema");
const { answerRequest } = await import("./requests");

test("answering a request sends the reply and leaves it open", async () => {
  const database = await db();
  const [request] = await database.insert(inboundRequests).values({ source: "form", kind: "request", email: "owner@shop.example" }).returning();
  await answerRequest(request.id, "What is your website?", "brendan@g.studio");
  const [saved] = await database.select().from(inboundRequests).where(eq(inboundRequests.id, request.id));
  assert.equal(saved.status, "open");
  assert.equal(saved.replyBody, "What is your website?");
});
