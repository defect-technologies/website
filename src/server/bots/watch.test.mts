/**
 * A bot that has a key but never checked in is told apart from a bot with no key, and a bot that calls the admin
 * without checking in has not stopped.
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
const { lastCheckIns, watchBots } = await import("./watch");
const { botWorker } = await import("../pipelineHealth");

after(closeDatabase);

it("says a bot with a key and no check-in has one", async () => {
  await (await db()).insert(botKeys).values({ bot: "outreach", name: "Outreach", keyHash: "hash", stages: ["new"], createdBy: "founder@defect.tech" });
  const checkIns = await lastCheckIns();
  assert.equal(botWorker("outreach", checkIns, new Date()).problem, "Bot never checked in");
  assert.equal(botWorker("onboarding", checkIns, new Date()).problem, "Bot isn't running");
});

it("does not report a bot that keeps calling the admin but leaves out its check-in", async () => {
  // Onboarding on Dec 20, 2026: its last check-in was 18:01 and it went on calling every 5 to 15 minutes.
  await (await db()).insert(botKeys).values({
    bot: "onboarding",
    name: "Onboarding",
    keyHash: "onboarding-hash",
    stages: ["paid"],
    createdBy: "founder@defect.tech",
    lastHeartbeatAt: new Date("2026-12-20T18:01:00Z"),
    lastUsedAt: new Date("2026-12-20T19:26:00Z"),
  });
  assert.deepEqual(await watchBots(new Date("2026-12-20T19:35:00Z")), { stopped: [], recovered: [] });
});
