import "server-only";
import { and, asc, countDistinct, desc, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { cache } from "react";
import { BOARD_LETTERS, type BoardDecision, type BoardLetter, type BoardOption, type BoardPick, type BoardRedraw, CLEARED, isRedrawn, redrawnMark, REPLACED, revisedLetter, revisingMark, UNJUDGED, verdictOf } from "@/lib/boards";
import { isTest } from "@/lib/testBusiness";
import type { NoteReading } from "@/lib/noteReading";
import { ACTIVE_JOB_STATUSES, asksAnewForNewDesign, BOARDS_STEP, founderNote } from "@/lib/previewJobs";
import { db } from "../db/client";
import { businesses, designBoards, designerClaims, previewJobs, type DesignBoard } from "../db/schema";
import { type Decider, deciders } from "../designers/people";
import { isTurnedAway } from "../leads/turnedAway";

/** How many decided boards the next draw and the next option writer learn from. */
const DECISIONS_KEPT = 200;

export type BoardWithLead = DesignBoard & { businessName: string; slug: string; isTest: boolean };

/** Saves the three options a job pictured. A job that reports again (the runner retried) replaces what it sent. */
export async function saveBoards(values: { businessId: string; jobId: string; options: BoardOption[]; pick: BoardPick | null }): Promise<DesignBoard> {
  const [board] = await (await db())
    .insert(designBoards)
    .values(values)
    .onConflictDoUpdate({ target: designBoards.jobId, set: { options: values.options, pick: values.pick } })
    .returning();
  return board;
}

const WITH_LEAD = { board: designBoards, businessName: businesses.businessName, slug: businesses.slug, source: businesses.source };

function withLead(row: { board: DesignBoard; businessName: string; slug: string; source: string }): BoardWithLead {
  return { ...row.board, businessName: row.businessName, slug: row.slug, isTest: isTest(row) };
}

export async function boardById(id: string): Promise<BoardWithLead | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await (await db()).select(WITH_LEAD).from(designBoards).innerJoin(businesses, eq(businesses.id, designBoards.businessId)).where(eq(designBoards.id, id));
  return row ? withLead(row) : null;
}

/** Boards no founder has chosen from yet, the one that has waited longest first. */
async function readBoardsWaiting(): Promise<BoardWithLead[]> {
  const rows = await (await db()).select(WITH_LEAD).from(designBoards).innerJoin(businesses, eq(businesses.id, designBoards.businessId)).where(and(isNull(designBoards.chosenAt), sql`not ${isTurnedAway}`)).orderBy(asc(designBoards.createdAt));
  return rows.map(withLead);
}

/** Read once for each page: Today's count, the tab's badge and the list of designs to choose all use it. */
export const boardsWaiting = cache(readBoardsWaiting);

/** The newest boards for every business, decided or not: what the next composer is told not to repeat. */
export async function newestBoards(limit: number): Promise<BoardWithLead[]> {
  const rows = await (await db()).select(WITH_LEAD).from(designBoards).innerJoin(businesses, eq(businesses.id, designBoards.businessId)).orderBy(desc(designBoards.createdAt)).limit(limit);
  return rows.map(withLead);
}

/**
 * The designs a founder is asked to choose from: for each business its newest boards that wait, the business that has
 * waited longest first. A business with older boards still waiting is asked once, about the newest.
 */
export async function boardsToChoose(): Promise<BoardWithLead[]> {
  const newest = new Map<string, BoardWithLead>();
  const waitingSince = new Map<string, Date>();
  for (const board of await boardsWaiting()) {
    newest.set(board.businessId, board);
    if (!waitingSince.has(board.businessId)) waitingSince.set(board.businessId, board.createdAt);
  }
  return [...newest.values()].sort((a, b) => waitingSince.get(a.businessId)!.getTime() - waitingSince.get(b.businessId)!.getTime());
}

/** How many businesses have designs that wait for a choice. The runner stops drawing new ones at the limit a founder set. */
export async function countBoardsWaiting(): Promise<number> {
  const [row] = await (await db())
    .select({ total: countDistinct(designBoards.businessId) })
    .from(designBoards)
    .innerJoin(businesses, eq(businesses.id, designBoards.businessId))
    .where(and(isNull(designBoards.chosenAt), sql`not ${isTurnedAway}`));
  return row?.total ?? 0;
}

/**
 * Takes a business's older waiting boards away when a founder decides about one, so it is asked once. They are cleared
 * a moment in the past: the decision made now stays the newest one, which is the one a build is held to.
 */
async function clearOlderWaiting(decided: DesignBoard, by: string): Promise<void> {
  await (await db())
    .update(designBoards)
    .set({ chosenLetter: CLEARED, feedback: "", chosenBy: by, chosenAt: new Date(Date.now() - 1000) })
    .where(and(eq(designBoards.businessId, decided.businessId), isNull(designBoards.chosenAt), lt(designBoards.createdAt, decided.createdAt)));
}

/** The newest boards of this business that still wait, or null when none do. */
export async function newestWaitingFor(businessId: string): Promise<DesignBoard | null> {
  const [board] = await (await db())
    .select()
    .from(designBoards)
    .where(and(eq(designBoards.businessId, businessId), isNull(designBoards.chosenAt)))
    .orderBy(desc(designBoards.createdAt))
    .limit(1);
  return board ?? null;
}

/** Boards a founder has chosen an option from, the newest choice first. A board they turned down is not one. */
export async function boardsDecided(limit = DECISIONS_KEPT): Promise<BoardWithLead[]> {
  const rows = await (await db())
    .select(WITH_LEAD)
    .from(designBoards)
    .innerJoin(businesses, eq(businesses.id, designBoards.businessId))
    .where(and(isNotNull(designBoards.chosenAt), inArray(designBoards.chosenLetter, [...BOARD_LETTERS])))
    .orderBy(desc(designBoards.chosenAt))
    .limit(limit);
  return rows.map(withLead);
}

function isLetter(value: string | null): value is BoardLetter {
  return (BOARD_LETTERS as readonly string[]).includes(value ?? "");
}

/**
 * Boards a founder has decided in any way (chosen, revised or turned down), the newest first. Boards Redraw all
 * replaced are left out: that judged the system, not the designs.
 */
async function boardsJudged(limit: number): Promise<BoardWithLead[]> {
  const rows = await (await db())
    .select(WITH_LEAD)
    .from(designBoards)
    .innerJoin(businesses, eq(businesses.id, designBoards.businessId))
    .where(and(isNotNull(designBoards.chosenAt), notInArray(designBoards.chosenLetter, UNJUDGED)))
    .orderBy(desc(designBoards.chosenAt))
    .limit(limit);
  return rows.map(withLead);
}

/** A decided board as the learning code reads it (src/lib/boards.ts), with who decided it: a founder or a designer. */
export function decisionOf(board: BoardWithLead, deciderOf: (email: string) => Decider): BoardDecision | null {
  const decided = verdictOf(board.chosenLetter);
  if (!decided) return null;
  const decider = deciderOf(board.chosenBy ?? "");
  return { business: board.businessName, options: board.options, ...decided, feedback: board.feedback, by: decider.name, role: decider.role, pick: board.pick ?? null };
}

/** Decided boards as the learning code reads them. */
export async function decisionsOf(boards: BoardWithLead[]): Promise<BoardDecision[]> {
  const deciderOf = await deciders();
  return boards.map((board) => decisionOf(board, deciderOf)).filter((decision): decision is BoardDecision => decision !== null);
}

/** Every founder's and designer's decisions, the newest first: what the next draw and option writer learn taste from. */
export async function decisions(limit = DECISIONS_KEPT): Promise<BoardDecision[]> {
  return decisionsOf(await boardsJudged(limit));
}

/** Records a founder's choice. Null when the board is gone, has no such option or was already chosen from: the first choice stands. */
export async function chooseBoard(id: string, letter: BoardLetter, feedback: string, by: string): Promise<DesignBoard | null> {
  const board = await boardById(id);
  if (!board || !board.options.some((option) => option.letter === letter)) return null;
  const [chosen] = await (await db())
    .update(designBoards)
    .set({ chosenLetter: letter, feedback: feedback.trim(), chosenBy: by, chosenAt: new Date() })
    .where(and(eq(designBoards.id, id), isNull(designBoards.chosenAt)))
    .returning();
  if (chosen) await clearOlderWaiting(chosen, by);
  return chosen ?? null;
}

/**
 * What a founder wrote in the note of the job that made these boards. The job that builds their choice carries it, so
 * the words are not lost when the build stops for the boards.
 */
export async function noteBehindBoards(board: Pick<DesignBoard, "jobId">): Promise<string> {
  const [job] = await (await db()).select({ note: previewJobs.note }).from(previewJobs).where(eq(previewJobs.id, board.jobId));
  return founderNote(job?.note ?? "");
}

/**
 * Records that a founder asked for the boards to be drawn again, with what they said: three revisions of the option
 * `base` names, or three new ones, noting the option they had `selected` while they wrote. Null when the board is gone,
 * has no such option or was already decided: the first decision stands.
 */
export async function redrawBoards(id: string, feedback: string, by: string, again: { base?: BoardLetter; selected?: BoardLetter | null } = {}): Promise<DesignBoard | null> {
  const board = await boardById(id);
  const named = again.base ?? again.selected;
  if (!board || (named && !board.options.some((option) => option.letter === named))) return null;
  const [turnedDown] = await (await db())
    .update(designBoards)
    .set({ chosenLetter: again.base ? revisingMark(again.base) : redrawnMark(again.selected ?? null), feedback: feedback.trim(), chosenBy: by, chosenAt: new Date() })
    .where(and(eq(designBoards.id, id), isNull(designBoards.chosenAt)))
    .returning();
  if (turnedDown) await clearOlderWaiting(turnedDown, by);
  return turnedDown ?? null;
}

/**
 * Replaces every board that waits, so the runner draws each lead's designs again with the system it has now. No founder
 * judged these designs, so it records no words and teaches no taste. Returns the boards it replaced; one a founder
 * decided meanwhile is left alone.
 */
export async function redrawWaiting(by: string): Promise<DesignBoard[]> {
  return decideWaiting(REPLACED, by);
}

/**
 * Takes every waiting board that no designer has claimed off the Designs page. No founder judged these designs, so
 * nothing is learned from them. A lead that has no site yet goes back to the ones the runner starts by itself, and it
 * draws new boards, never the cleared ones on the runner's disk.
 */
export async function clearWaiting(by: string): Promise<DesignBoard[]> {
  const claimed = (await db()).select({ businessId: designerClaims.businessId }).from(designerClaims);
  const cleared = await decideWaiting(CLEARED, by, notInArray(designBoards.businessId, claimed));
  await releaseForRunner(cleared.map((board) => board.businessId));
  return cleared;
}

/** Lets the runner start these businesses again by itself, where nothing is built or in the queue for them. */
async function releaseForRunner(businessIds: string[]): Promise<void> {
  if (!businessIds.length) return;
  const database = await db();
  const inWork = database.select({ businessId: previewJobs.businessId }).from(previewJobs).where(inArray(previewJobs.status, [...ACTIVE_JOB_STATUSES]));
  await database
    .update(businesses)
    .set({ previewRequestedAt: null, previewRequestedBy: "" })
    .where(and(inArray(businesses.id, businessIds), eq(businesses.previewUrl, ""), eq(businesses.stage, "new"), notInArray(businesses.id, inWork)));
}

async function decideWaiting(mark: string, by: string, among?: SQL): Promise<DesignBoard[]> {
  return (await db())
    .update(designBoards)
    .set({ chosenLetter: mark, feedback: "", chosenBy: by, chosenAt: new Date() })
    .where(and(isNull(designBoards.chosenAt), among))
    .returning();
}

/**
 * What the runner draws a lead's boards again from: set while the lead's newest board is one a founder turned down.
 * Once the new boards arrive they are the newest, and this is null again.
 */
export async function redrawFor(businessId: string): Promise<BoardRedraw | null> {
  const [newest] = await (await db()).select().from(designBoards).where(eq(designBoards.businessId, businessId)).orderBy(desc(designBoards.createdAt)).limit(1);
  const fresh = newest?.chosenLetter === REPLACED || newest?.chosenLetter === CLEARED;
  if (!newest || !(fresh || isRedrawn(newest.chosenLetter) || revisedLetter(newest.chosenLetter))) return null;
  const decided = verdictOf(newest.chosenLetter);
  const letter = decided?.letter;
  const named = !letter ? {} : decided.verdict === "revise" ? { base: letter } : { selected: letter };
  const replaced = fresh ? { replaced: true as const } : {};
  return { feedback: newest.feedback, by: (await deciders())(newest.chosenBy ?? "").name, ...named, ...replaced, board: newest.id };
}

async function boardBefore(board: Pick<DesignBoard, "businessId" | "createdAt">): Promise<DesignBoard | undefined> {
  const [earlier] = await (await db())
    .select()
    .from(designBoards)
    .where(and(eq(designBoards.businessId, board.businessId), lt(designBoards.createdAt, board.createdAt)))
    .orderBy(desc(designBoards.createdAt))
    .limit(1);
  return earlier;
}

/** The notes someone gave when they turned down the lead's previous designs and asked for these, or "" when none. */
export async function notesBehind(board: Pick<DesignBoard, "businessId" | "createdAt">): Promise<string> {
  const earlier = await boardBefore(board);
  const askedForThese = earlier && (isRedrawn(earlier.chosenLetter) || revisedLetter(earlier.chosenLetter));
  return askedForThese ? earlier.feedback : "";
}

/** The board a lead had before this one, when a founder asked for these as revisions of one of its options. */
export async function revisionOf(board: Pick<DesignBoard, "businessId" | "createdAt">): Promise<{ option: BoardOption; feedback: string } | null> {
  const earlier = await boardBefore(board);
  const letter = revisedLetter(earlier?.chosenLetter ?? null);
  const option = letter ? earlier?.options.find((entry) => entry.letter === letter) : undefined;
  return option ? { option, feedback: earlier!.feedback } : null;
}

/** Keeps what a decision's note asks for, read once it was made. */
export async function saveReading(id: string, reading: NoteReading | null): Promise<void> {
  if (reading) await (await db()).update(designBoards).set({ reading }).where(eq(designBoards.id, id));
}

export type BoardChoice = { letter: BoardLetter; feedback: string; by: string; reading: NoteReading | null };

/**
 * The build of this board's choice failed, and no site has been built for the business since, so the choice still
 * waits to be built. The names are written out because Drizzle drops the table from a column in a one-table query.
 */
export const choiceBuildFailed = sql<boolean>`exists (select 1 from ${previewJobs} failed where failed.id = ${designBoards}.built_job_id and failed.status = 'failed'
  and not exists (select 1 from ${previewJobs} later where later.business_id = ${designBoards}.business_id and later.status = 'done' and later.step <> ${BOARDS_STEP} and later.finished_at > failed.finished_at))`;

/** Whether a preview job builds a chosen option: unbuiltDecision and its letter, for a query that reads many jobs. */
export const takesChoice = sql<boolean>`coalesce((select ${designBoards}.chosen_letter in ${[...BOARD_LETTERS]} from ${designBoards}
  where ${designBoards}.business_id = ${previewJobs}.business_id and ${designBoards}.chosen_at is not null
    and (${designBoards}.built_job_id is null or ${designBoards}.built_job_id = ${previewJobs}.id or ${choiceBuildFailed})
  order by ${designBoards}.chosen_at desc limit 1), false)`;

/** Ends the wait of every choice whose build failed. The job that drew the boards is stamped, since no build ever takes it. */
async function letGoFailedChoices(businessId: string): Promise<void> {
  await (await db()).update(designBoards).set({ builtJobId: sql`${designBoards.jobId}` }).where(and(eq(designBoards.businessId, businessId), choiceBuildFailed));
}

/** The lead's newest decided board that no other job has built from: what a build job for it is held to. */
async function unbuiltDecision(businessId: string, jobId: string): Promise<DesignBoard | null> {
  const [board] = await (await db())
    .select()
    .from(designBoards)
    .where(and(eq(designBoards.businessId, businessId), isNotNull(designBoards.chosenAt), or(isNull(designBoards.builtJobId), eq(designBoards.builtJobId, jobId), choiceBuildFailed)))
    .orderBy(desc(designBoards.chosenAt))
    .limit(1);
  return board ?? null;
}

/** Whether a build job for this lead would build a chosen option, without taking the choice for it. */
export async function choiceWaitsFor(businessId: string, jobId: string): Promise<boolean> {
  return isLetter((await unbuiltDecision(businessId, jobId))?.chosenLetter ?? null);
}

/**
 * The choice a build job carries to the runner: the lead's newest decided board, when no other job has built from it.
 * The first job to claim it is the one that builds it, and it gets the same choice again if it is cut off and resumed.
 * When that build fails, the next job takes the choice over, unless its note asks for a new design.
 */
export async function choiceForJob(businessId: string, jobId: string, note = ""): Promise<BoardChoice | null> {
  if (asksAnewForNewDesign(note)) await letGoFailedChoices(businessId);
  const board = await unbuiltDecision(businessId, jobId);
  if (!board || !isLetter(board.chosenLetter)) return null;
  if (board.builtJobId !== jobId) await (await db()).update(designBoards).set({ builtJobId: jobId }).where(eq(designBoards.id, board.id));
  return { letter: board.chosenLetter, feedback: board.feedback, by: (await deciders())(board.chosenBy ?? "").name, reading: board.reading ?? null };
}

/** The lead's newest boards, decided or not. */
export async function newestBoardFor(businessId: string): Promise<DesignBoard | null> {
  const [board] = await (await db()).select().from(designBoards).where(eq(designBoards.businessId, businessId)).orderBy(desc(designBoards.createdAt)).limit(1);
  return board ?? null;
}

/** Of these leads, the ones that have design boards: they get new designs, so their old preview needs no kit update. */
export async function withBoards(businessIds: string[]): Promise<Set<string>> {
  if (!businessIds.length) return new Set();
  const rows = await (await db()).selectDistinct({ id: designBoards.businessId }).from(designBoards).where(inArray(designBoards.businessId, businessIds));
  return new Set(rows.map((row) => row.id));
}

/** Whether the lead has boards that still wait for a founder: a build of it would be built without their choice. */
export async function waitingBoardFor(businessId: string): Promise<DesignBoard | null> {
  const [board] = await (await db()).select().from(designBoards).where(and(eq(designBoards.businessId, businessId), isNull(designBoards.chosenAt))).orderBy(desc(designBoards.createdAt)).limit(1);
  return board ?? null;
}
