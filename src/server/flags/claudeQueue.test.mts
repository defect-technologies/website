/**
 * Claude works only the flags a founder handed to it, and a claim with no report goes back to the queue once it is
 * older than a session can last.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

mock.module("server-only", {});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

mock.module("../flags/notify", { namedExports: { alertFounders: async () => {}, emailFounders: async () => {} } });

const { claimClaudeFlag, handFlagToClaude, reportClaudeFlag, waitingClaudeFlags } = await import("./claudeQueue");
const { raiseFlag, resolveFlag } = await import("../bots/flags");

const MINUTE = 60_000;
const claimedNote = (minutesAgo: number) => `Claude started on this ${new Date(Date.now() - minutesAgo * MINUTE).toISOString()}.`;

const FOUNDER = "founder@defect.tech";

const insertClaudeFlag = async (reviewer: string, note: string) => {
  const claimedAt = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/.exec(note)?.[0];
  const [flag] = await database
    .insert(schema.flags)
    .values({ bot: "runner", priority: "review", fixer: "claude", headline: "Fix it", reviewer, note, updatedAt: claimedAt ? new Date(claimedAt) : new Date() })
    .returning();
  return flag.id;
};

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
});

after(async () => {
  await pglite.close();
});

describe("a flag claimed by Claude", () => {
  it("stays claimed while a session could still be running", async () => {
    const id = await insertClaudeFlag("claude", claimedNote(10));
    assert.ok(!(await waitingClaudeFlags()).some((flag) => flag.id === id));
    assert.equal(await claimClaudeFlag(id), false);
  });

  it("is listed and can be claimed again once the claim is older than a session can last", async () => {
    const id = await insertClaudeFlag("claude", claimedNote(90));
    assert.ok((await waitingClaudeFlags()).some((flag) => flag.id === id));
    assert.equal(await claimClaudeFlag(id), true);
    const [claimed] = await database.select().from(schema.flags).where(eq(schema.flags.id, id));
    assert.ok(Date.now() - new Date(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/.exec(claimed.note)![0]).getTime() < MINUTE);
    assert.equal(await claimClaudeFlag(id), false);
  });
});

const report = { needs: "fix" as const, ask: "Fix it", options: [], fixer: "claude" as const, topic: "build" as const, urgent: false, details: "" };
const listed = async (id: string) => (await waitingClaudeFlags()).some((flag) => flag.id === id);
const stored = async (id: string) => (await database.select().from(schema.flags).where(eq(schema.flags.id, id)))[0];
let cards = 0;
const botFlag = async () => (await raiseFlag("runner", null, { ...report, headline: `Card ${(cards += 1)}` })).flag;

describe("a flag a bot assigns to Claude", () => {
  it("waits for a founder to hand it over", async () => {
    const { id } = await botFlag();
    assert.equal(await listed(id), false);
    assert.equal(await claimClaudeFlag(id), false);
    await handFlagToClaude(id, FOUNDER);
    assert.equal(await listed(id), true);
    assert.equal(await claimClaudeFlag(id), true);
  });

  it("needs a new hand-over once a new report changes it", async () => {
    const flag = await botFlag();
    await handFlagToClaude(flag.id, FOUNDER);
    await raiseFlag("runner", null, { ...report, headline: flag.headline });
    assert.equal((await stored(flag.id)).reviewer, "");
    assert.equal(await listed(flag.id), false);
  });

  it("keeps a founder's answer over a session's late report", async () => {
    const { id } = await botFlag();
    await handFlagToClaude(id, FOUNDER);
    await claimClaudeFlag(id);
    await resolveFlag(id, "answered", "Leave it alone", FOUNDER);
    assert.equal(await reportClaudeFlag(id, "fixed", "Done"), null);
    assert.equal((await stored(id)).note, "Leave it alone");
  });

  it("is not reclaimed after a stalled session when a report changed it since", async () => {
    const id = await insertClaudeFlag("claude", claimedNote(90));
    await database.update(schema.flags).set({ updatedAt: new Date() }).where(eq(schema.flags.id, id));
    assert.equal(await listed(id), false);
    assert.equal(await claimClaudeFlag(id), false);
  });
});
