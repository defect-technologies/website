/**
 * What happens around a design decision: a failed build keeps the choice, Clear all leaves a designer's business alone,
 * a stale page changes nothing newer, and no typed word is lost.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { claim, closeDatabase, database, fail, lead, leadNow, resetQueue, succeed } from "../runner/queueTestSetup.mjs";

mock.module(new URL("./noteReader.ts", import.meta.url).href, { namedExports: { readNote: async () => null } });

after(closeDatabase);
const { and, eq } = await import("drizzle-orm");
const { activity, designBoards, designerClaims, designers, previewJobs } = await import("../db/schema");
const store = await import("./store");
const { decideBoard } = await import("./decide");
const { pipelineRow } = await import("../pipeline");
const { nextLeadToBuild, requestPreview } = await import("../runner/jobs");
const { updateRunnerSettings } = await import("../runner/settings");
const { MAX_NOTE_TEXT } = await import("@/lib/review");
const { NEW_DESIGN_NOTE } = await import("@/lib/previewJobs");

beforeEach(resetQueue);

const option = (letter: string) => ({ letter, name: `Direction ${letter}`, pictures: {} });

/** A lead with three designs that wait, made `minutesAgo`. */
async function waitingBoard(fields: Record<string, unknown> = {}, minutesAgo = 10) {
  const business = await lead({ previewRequestedAt: new Date(), previewRequestedBy: "auto-queue", ...fields });
  const [job] = await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "auto-queue", status: "done", finishedAt: new Date() }).returning();
  const [board] = await database
    .insert(designBoards)
    .values({ businessId: business.id, jobId: job.id, options: ["a", "b", "c"].map(option), createdAt: new Date(Date.now() - minutesAgo * 60_000) } as never)
    .returning();
  return { business, board };
}

test("when the build of a chosen design fails, the retry still builds that design, until a build works", async () => {
  await updateRunnerSettings({ designBoards: true }, "one@example.com");
  const { business, board } = await waitingBoard();
  await store.chooseBoard(board.id, "b", "", "brendan@g.studio");
  await requestPreview(business, "brendan@g.studio");
  const first = await claim();
  assert.ok(first.board);
  await fail(first.job.id);
  assert.equal((await pipelineRow(business.id))?.place.cause, "build_queued", "the queued retry shows as a build, not as drawing");
  const retry = await claim();
  assert.equal((retry.board as { letter: string }).letter, "b");
  assert.equal(retry.boards, true);
  await succeed(retry.job.id);
  await requestPreview(await leadNow(business.id), "brendan@g.studio");
  assert.equal((await claim()).board, undefined);
});

test("asking for a new design lets go of a chosen design whose build failed, for good", async () => {
  await updateRunnerSettings({ designBoards: true }, "one@example.com");
  const { business, board } = await waitingBoard();
  await store.chooseBoard(board.id, "b", "", "brendan@g.studio");
  await requestPreview(business, "brendan@g.studio", NEW_DESIGN_NOTE);
  const chosen = await claim();
  assert.ok(chosen.board, "the choice's own build can carry the line from the boards' note");
  await fail(chosen.job.id);
  const retry = await claim();
  assert.ok(retry.board, "and so can its automatic retry");
  await fail(retry.job.id);
  await requestPreview(await leadNow(business.id), "brendan@g.studio", NEW_DESIGN_NOTE);
  const fresh = await claim();
  assert.deepEqual([fresh.board, fresh.boards], [undefined, true]);
  await fail(fresh.job.id);
  await requestPreview(await leadNow(business.id), "brendan@g.studio");
  assert.equal((await claim()).board, undefined, "a later build doesn't take the old choice back");
});

test("Clear all leaves a designer's designs, and the runner can start a cleared lead again", async () => {
  const unclaimed = await waitingBoard();
  const claimed = await waitingBoard();
  const [designer] = await database.insert(designers).values({ email: "dee@example.com", name: "Dee", addedBy: "one@example.com" }).returning();
  await database.insert(designerClaims).values({ businessId: claimed.business.id, designerId: designer.id });
  const cleared = await store.clearWaiting("one@example.com");
  assert.deepEqual(cleared.map((board) => board.businessId), [unclaimed.business.id]);
  assert.deepEqual((await store.boardsWaiting()).map((board) => board.businessId), [claimed.business.id]);
  assert.equal((await nextLeadToBuild())?.id, unclaimed.business.id);
});

test("a decision on an older page leaves the newer designs waiting", async () => {
  const { business, board: older } = await waitingBoard({}, 20);
  const [job] = await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "auto-queue", status: "done" }).returning();
  const [newer] = await database.insert(designBoards).values({ businessId: business.id, jobId: job.id, options: ["a", "b", "c"].map(option) } as never).returning();
  await store.redrawBoards(older.id, "Bolder.", "one@example.com");
  assert.equal(await store.chooseBoard(older.id, "a", "", "two@example.com"), null);
  assert.equal((await store.waitingBoardFor(business.id))?.id, newer.id);
});

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const notesOn = async (businessId: string) => (await database.select().from(activity).where(and(eq(activity.businessId, businessId), eq(activity.action, "note")))).map((row) => row.detail);

test("a decision that comes second is not applied, and its note is kept on the business", async () => {
  const { business, board } = await waitingBoard();
  assert.deepEqual(await decideBoard("choose", form({ id: board.id, letter: "a" }), "one@example.com"), { missed: false });
  assert.deepEqual(await decideBoard("choose", form({ id: board.id, letter: "b", feedback: "Use their red." }), "two@example.com"), { missed: true });
  assert.deepEqual(await notesOn(business.id), ["Use their red."]);
  assert.equal((await store.boardById(board.id))!.chosenLetter, "a");
});

test("a note longer than a note may be still decides the designs", async () => {
  const { board } = await waitingBoard();
  assert.deepEqual(await decideBoard("revise", form({ id: board.id, letter: "a", feedback: "x".repeat(2600) }), "one@example.com"), { missed: false });
  assert.equal((await store.boardById(board.id))!.feedback.length, MAX_NOTE_TEXT);
});
