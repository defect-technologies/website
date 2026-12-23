/**
 * A bot that has a key but never checked in is told apart from a bot with no key.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, it, mock } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../db/client");
const { botKeys } = await import("../db/schema");
const { lastCheckIns } = await import("./watch");
const { botWorker } = await import("../pipelineHealth");

after(closeDatabase);

it("says a bot with a key and no check-in has one", async () => {
  await (await db()).insert(botKeys).values({ bot: "outreach", name: "Outreach", keyHash: "hash", stages: ["new"], createdBy: "founder@defect.tech" });
  const checkIns = await lastCheckIns();
  assert.equal(botWorker("outreach", checkIns, new Date()).problem, "No check-in");
  assert.equal(botWorker("onboarding", checkIns, new Date()).problem, "No bot");
});
