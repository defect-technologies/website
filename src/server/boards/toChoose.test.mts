/**
 * The designs a founder is asked about: one set for each business, the newest, and the business that waited longest first.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/.
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);

const { db } = await import("../db/client");
const { businesses, designBoards, previewJobs } = await import("../db/schema");
const { boardsToChoose, chooseBoard, countBoardsWaiting } = await import("./store");
const database = await db();

const MINUTE = 60_000;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
const options = ["a", "b", "c"].map((letter) => ({ letter, name: `Option ${letter}`, pictures: { desktop: "", phone: "", board: "" } }));

let made = 0;
async function lead(name: string) {
  made += 1;
  const [row] = await database.insert(businesses).values({ businessName: name, slug: `choose-${made}`, linkCode: `choose-${made}` }).returning();
  return row;
}

async function board(businessId: string, createdAt: Date) {
  const [job] = await database.insert(previewJobs).values({ businessId, status: "done", requestedBy: "auto-queue", finishedAt: createdAt }).returning();
  const [row] = await database.insert(designBoards).values({ businessId, jobId: job.id, options, createdAt } as never).returning();
  return row;
}

test("a business with two sets of waiting designs is asked once, about the newest, and counts once", async () => {
  const bakery = await lead("Waiting Bakery");
  const dental = await lead("New Dental");
  const older = await board(bakery.id, minutesAgo(90));
  const other = await board(dental.id, minutesAgo(60));
  const newer = await board(bakery.id, minutesAgo(30));

  // The bakery has waited longest, so it is first, with its newest designs.
  assert.deepEqual((await boardsToChoose()).map((waiting) => waiting.id), [newer.id, other.id]);
  assert.equal(await countBoardsWaiting(), 2);

  const chosen = await chooseBoard(newer.id, "b", "", "one@example.com");
  assert.equal(chosen?.chosenLetter, "b");
  assert.deepEqual((await boardsToChoose()).map((waiting) => waiting.id), [other.id], "the older designs of the bakery left with the choice");

  const rows = await database.select().from(designBoards);
  const cleared = rows.find((row) => row.id === older.id);
  assert.equal(cleared?.chosenLetter, "cleared");
  // The choice is the later decision, so the build is held to it and not to the cleared designs.
  assert.ok(cleared!.chosenAt! < chosen!.chosenAt!);
});
