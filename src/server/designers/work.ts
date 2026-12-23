import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { isRedrawn, revisedLetter, verdictOf } from "@/lib/boards";
import { type BoardState, monthlyFeeCents, SIGNED_UP, UNFINISHED, type WorkFacts, type WorkStatus, workStatus } from "@/lib/designerWork";
import { ACTIVE_JOB_STATUSES, isSkipped } from "@/lib/previewJobs";
import type { Turn, TurnPaths } from "@/lib/turn";
import { boardsWaiting, type BoardWithLead } from "../boards/store";
import { db } from "../db/client";
import { businesses, designBoards, designerClaims, previewJobs, previewReviews, type Business, type DesignBoard, type PreviewJob } from "../db/schema";
import { isReviewable, reviewQueue, type ReviewItem } from "../review/queue";
import { outreachSettings } from "../settings";
import { turnsOf } from "../turn";
import { designerById } from "./people";

export const DESIGNER_TURN_PATHS: TurnPaths = { design: (id) => `/designer/designs/${id}`, review: (id) => `/designer/review?id=${id}` };

/** What a designer may know of a business they took: never the owner's email, phone or the emails we sent. */
const SAFE_COLUMNS = {
  id: businesses.id,
  businessName: businesses.businessName,
  website: businesses.website,
  niche: businesses.niche,
  area: businesses.area,
  stage: businesses.stage,
  source: businesses.source,
  previewUrl: businesses.previewUrl,
  previewBuiltAt: businesses.previewBuiltAt,
  firstSentAt: businesses.firstSentAt,
  followUpSentAt: businesses.followUpSentAt,
  clickedAt: businesses.clickedAt,
  clickCount: businesses.clickCount,
  repliedAt: businesses.repliedAt,
  paidAt: businesses.paidAt,
  cancelledAt: businesses.cancelledAt,
  plan: businesses.plan,
  priceArm: businesses.priceArm,
  claimedAt: designerClaims.claimedAt,
};

export type DesignerBusiness = Omit<ClaimedRow, "plan" | "priceArm"> & {
  status: WorkStatus;
  /** One month of the client's fee, in cents, once the business signed up and the designer chose its design or reviewed it. Zero until then. */
  earnedCents: number;
  /** The newest board, for a link to it. */
  boardId: string | null;
};

async function claimedRows(designerId: string) {
  return (await db()).select(SAFE_COLUMNS).from(designerClaims).innerJoin(businesses, eq(businesses.id, designerClaims.businessId)).where(eq(designerClaims.designerId, designerId)).orderBy(desc(designerClaims.claimedAt));
}

type ClaimedRow = Awaited<ReturnType<typeof claimedRows>>[number];

/** The first row per business of rows ordered newest first. */
function newestPer<T extends { businessId: string }>(rows: T[]): Map<string, T> {
  const newest = new Map<string, T>();
  for (const row of rows) if (!newest.has(row.businessId)) newest.set(row.businessId, row);
  return newest;
}

async function newestBoards(ids: string[]): Promise<Map<string, DesignBoard>> {
  if (!ids.length) return new Map();
  return newestPer(await (await db()).select().from(designBoards).where(inArray(designBoards.businessId, ids)).orderBy(desc(designBoards.createdAt)));
}

/** Each business's newest finished preview job, and the businesses with one queued or running. */
async function jobsOf(ids: string[]): Promise<{ newestFinished: Map<string, PreviewJob>; active: Set<string> }> {
  if (!ids.length) return { newestFinished: new Map(), active: new Set() };
  const jobs = await (await db()).select().from(previewJobs).where(and(inArray(previewJobs.businessId, ids), eq(previewJobs.kind, "preview"))).orderBy(desc(previewJobs.createdAt));
  const isActive = (job: PreviewJob) => (ACTIVE_JOB_STATUSES as readonly string[]).includes(job.status);
  return { newestFinished: newestPer(jobs.filter((job) => !isActive(job))), active: new Set(jobs.filter(isActive).map((job) => job.businessId)) };
}

export function boardState(board: Pick<DesignBoard, "chosenAt" | "chosenLetter"> | undefined): BoardState {
  if (!board) return "none";
  if (!board.chosenAt) return "waiting";
  if (isRedrawn(board.chosenLetter) || revisedLetter(board.chosenLetter)) return "redrawing";
  return verdictOf(board.chosenLetter)?.verdict === "chose" ? "chosen" : "none";
}

type Known = { boards: Map<string, DesignBoard>; jobs: Awaited<ReturnType<typeof jobsOf>>; reviewing: Set<string> };

function factsOf(row: ClaimedRow, known: Known): WorkFacts {
  const finished = known.jobs.newestFinished.get(row.id);
  return {
    ...row,
    board: boardState(known.boards.get(row.id)),
    building: known.jobs.active.has(row.id),
    failed: finished?.status === "failed" && !isSkipped(finished),
    awaitingReview: known.reviewing.has(row.id),
  };
}

/** Of these businesses, the ones whose design the designer chose or whose preview they reviewed. A claim alone is not work. */
async function workedOn(designerId: string, ids: string[]): Promise<Set<string>> {
  const email = (await designerById(designerId))?.email;
  if (!email || !ids.length) return new Set();
  const database = await db();
  const [decided, reviewed] = await Promise.all([
    database.select({ businessId: designBoards.businessId, chosenLetter: designBoards.chosenLetter }).from(designBoards).where(and(inArray(designBoards.businessId, ids), eq(designBoards.chosenBy, email))),
    database.select({ businessId: previewReviews.businessId }).from(previewReviews).where(and(inArray(previewReviews.businessId, ids), eq(previewReviews.reviewedBy, email))),
  ]);
  const chosen = decided.filter((board) => verdictOf(board.chosenLetter)?.verdict === "chose");
  return new Set([...chosen, ...reviewed].map((row) => row.businessId));
}

/** Every business the designer took, the newest first, with where it stands and what it earned them. */
export async function designerBusinesses(designerId: string, now = Date.now()): Promise<DesignerBusiness[]> {
  const rows = await claimedRows(designerId);
  const ids = rows.map((row) => row.id);
  const [boards, jobs, reviewing, { followUpAfterDays }, worked] = await Promise.all([newestBoards(ids), jobsOf(ids), reviewQueue(ids.length, ids), outreachSettings(), workedOn(designerId, ids)]);
  const known: Known = { boards, jobs, reviewing: new Set(reviewing.map((item) => item.id)) };
  return rows.map(({ plan, priceArm, ...row }) => {
    const status = workStatus(factsOf({ plan, priceArm, ...row }, known), followUpAfterDays, now);
    return { ...row, status, earnedCents: SIGNED_UP.includes(status) && worked.has(row.id) ? monthlyFeeCents(plan, priceArm) : 0, boardId: boards.get(row.id)?.id ?? null };
  });
}

/** The designer's own businesses' boards that wait for their choice, the longest waiting first. */
export async function designerBoardsWaiting(ids: string[]): Promise<BoardWithLead[]> {
  const mine = new Set(ids);
  return (await boardsWaiting()).filter((board) => mine.has(board.businessId));
}

export async function claimedIds(designerId: string): Promise<string[]> {
  const rows = await (await db()).select({ id: designerClaims.businessId }).from(designerClaims).where(eq(designerClaims.designerId, designerId));
  return rows.map((row) => row.id);
}

/** The designer's built previews that wait for their review, in the order the founders' Review page takes them. */
export async function designerReviewQueue(designerId: string): Promise<ReviewItem[]> {
  const ids = await claimedIds(designerId);
  return reviewQueue(ids.length, ids);
}

/** Everything that waits for the designer, in the order to take it. */
export async function designerTurns(designerId: string): Promise<Turn[]> {
  const ids = await claimedIds(designerId);
  const [previews, boards] = await Promise.all([reviewQueue(ids.length, ids), designerBoardsWaiting(ids)]);
  return turnsOf(previews, boards, DESIGNER_TURN_PATHS);
}

/** What kind of business each one is and where, such as "Bakery in Pasadena", for a designer choosing one to take. */
export async function placesOf(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await (await db()).select({ id: businesses.id, niche: businesses.niche, area: businesses.area }).from(businesses).where(inArray(businesses.id, ids));
  const place = (niche: string, area: string) => [niche, area].filter(Boolean).join(" in ");
  return new Map(rows.map((row) => [row.id, place(row.niche, row.area).replace(/^./, (first) => first.toUpperCase())]));
}

/** A founder has a business once its preview was approved or sent on, so a designer's old tab changes nothing there. */
export async function closedToDesigner(lead: Business): Promise<boolean> {
  if (!isReviewable(lead.stage)) return true;
  const [approved] = await (await db())
    .select({ id: previewReviews.id })
    .from(previewReviews)
    .where(and(eq(previewReviews.businessId, lead.id), eq(previewReviews.previewUrl, lead.previewUrl), eq(previewReviews.verdict, "approved")))
    .limit(1);
  return Boolean(approved);
}

/** Statuses with no design chosen yet: the business's next designs wait in the pool for another designer. */
const BACK_TO_POOL: readonly WorkStatus[] = ["your_choice", "designing"];

/**
 * Ends a leaving designer's claim on everything they had not finished. Returns how many wait in the pool for another
 * designer, and how many are now the founders' to review.
 */
export async function releaseUnfinished(designerId: string): Promise<{ toPool: number; toFounders: number }> {
  const unfinished = (await designerBusinesses(designerId)).filter((business) => UNFINISHED.includes(business.status));
  const toPool = unfinished.filter((business) => BACK_TO_POOL.includes(business.status)).length;
  if (unfinished.length) {
    await (await db()).delete(designerClaims).where(and(eq(designerClaims.designerId, designerId), inArray(designerClaims.businessId, unfinished.map((business) => business.id))));
  }
  return { toPool, toFounders: unfinished.length - toPool };
}
