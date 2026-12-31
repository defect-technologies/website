import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { cache } from "react";
import { boardStateOf, causeSpec, placeOf, STEP_CAUSES, STEPS, type Cause, type LadderFacts, type LadderSettings, type Place, type Step } from "@/lib/ladder";
import type { Bot } from "@/lib/bots";
import { needsFounder } from "@/lib/botWatch";
import { isTest } from "@/lib/testBusiness";
import type { FlagRow } from "./bots/flags";
import { lastCheckIns } from "./bots/watch";
import { db } from "./db/client";
import { businesses, designBoards, previewJobs, previewReviews, type Business, type PreviewJob } from "./db/schema";
import { choiceBuildFailed } from "./boards/store";
import { isReachable } from "./leads/reachable";
import type { ThreadSummary } from "./mail/threads";
import { sendsByItself } from "./outreach/autoSend";
import { flagsOnce, queueOnce, runnerSettingsOnce, threadsOnce } from "./requestCache";
import { buildsAskedBy, newestFirst } from "./runner/jobs";
import { runnerStatus } from "./runner/status";

/** The build columns the pipeline reads. The log, critic notes and launch result stay in the database. */
export type PipelineJob = Pick<PreviewJob, "id" | "businessId" | "kind" | "status" | "step" | "note" | "requestedBy" | "runnerName" | "criticVerdict" | "createdAt" | "claimedAt" | "startedAt" | "finishedAt"> & { /** A founder asked for this build, or for the one it retries. */ askedByFounder: boolean };

export type PipelineRow = {
  business: Business;
  place: Place;
  /** Where the business is without the question that a bot asks about it. */
  beneath: Place;
  job: PipelineJob | null;
  /** The runner works on this business at this moment. */
  working: boolean;
  /** The design boards that wait for a choice, when the business is at that cause. */
  boardId: string | null;
  /** What a bot asks about the business, the oldest question first. */
  flags: FlagRow[];
  /** What stops the first email, each written as what to do about it. */
  sendBlockers: string[];
  /** When the business got to where it is now. */
  since: Date | null;
};

export type StepGroup = { cause: Cause; rows: PipelineRow[] };

async function latestJobs(): Promise<Map<string, PipelineJob>> {
  const database = await db();
  const asked = buildsAskedBy(database);
  const rows = await database
    .selectDistinctOn([previewJobs.businessId], {
      id: previewJobs.id,
      businessId: previewJobs.businessId,
      kind: previewJobs.kind,
      status: previewJobs.status,
      step: previewJobs.step,
      note: previewJobs.note,
      requestedBy: previewJobs.requestedBy,
      runnerName: previewJobs.runnerName,
      criticVerdict: previewJobs.criticVerdict,
      createdAt: previewJobs.createdAt,
      claimedAt: previewJobs.claimedAt,
      startedAt: previewJobs.startedAt,
      finishedAt: previewJobs.finishedAt,
      askedByFounder: sql<boolean>`coalesce(${asked.byFounder}, false)`,
    })
    .from(previewJobs)
    .leftJoin(asked, eq(asked.businessId, previewJobs.businessId))
    .orderBy(previewJobs.businessId, ...newestFirst);
  return new Map(rows.map((job) => [job.businessId, job]));
}

type BoardFacts = { waitingId: string | null; waitingSince: Date | null; decided: { chosenLetter: string | null; builtJobId: string | null; at: Date } | null };

/**
 * Each lead's boards, read once: the newest that waits for a choice (the one a founder is asked about), how long the
 * lead has waited, and the last decision made about any of its boards.
 */
async function readBoardFacts(): Promise<Map<string, BoardFacts>> {
  const rows = await (await db())
    .select({ id: designBoards.id, businessId: designBoards.businessId, chosenAt: designBoards.chosenAt, chosenLetter: designBoards.chosenLetter, builtJobId: designBoards.builtJobId, createdAt: designBoards.createdAt, buildFailed: choiceBuildFailed })
    .from(designBoards)
    .orderBy(asc(designBoards.createdAt));
  const facts = new Map<string, BoardFacts>();
  for (const board of rows) {
    const known = facts.get(board.businessId) ?? { waitingId: null, waitingSince: null, decided: null };
    const waits = !board.chosenAt;
    const laterDecision = board.chosenAt && (!known.decided || board.chosenAt >= known.decided.at);
    facts.set(board.businessId, {
      waitingId: waits ? board.id : known.waitingId,
      waitingSince: waits ? (known.waitingSince ?? board.createdAt) : known.waitingSince,
      decided: laterDecision ? { chosenLetter: board.chosenLetter, builtJobId: board.buildFailed ? null : board.builtJobId, at: board.chosenAt! } : known.decided,
    });
  }
  return facts;
}

export const boardFacts = cache(readBoardFacts);

/** How many businesses have designs that wait for a choice, from the boards a page has read already. */
export async function businessesWithWaitingDesigns(): Promise<number> {
  return [...(await boardFacts()).values()].filter((facts) => facts.waitingId).length;
}

/** The newest verdict on the preview each business has now. */
async function readPresentReviews(): Promise<Map<string, "approved" | "changes">> {
  const rows = await (await db())
    .select({ businessId: previewReviews.businessId, verdict: previewReviews.verdict })
    .from(previewReviews)
    .innerJoin(businesses, and(eq(businesses.id, previewReviews.businessId), eq(businesses.previewUrl, previewReviews.previewUrl)))
    .orderBy(asc(previewReviews.reviewedAt));
  return new Map(rows.map((row) => [row.businessId, row.verdict]));
}

export const presentReviews = cache(readPresentReviews);

/** Leads whose present preview the runner built, and whether a repair of a founder's notes made it. */
async function runnerPreviews(): Promise<Map<string, { repaired: boolean }>> {
  const rows = await (await db())
    .select({ businessId: previewJobs.businessId, repaired: sql<boolean>`coalesce(jsonb_typeof(${previewJobs.result} -> 'repairs') = 'array', false)` })
    .from(previewJobs)
    .innerJoin(businesses, and(eq(businesses.id, previewJobs.businessId), eq(businesses.previewUrl, previewJobs.previewUrl)))
    .where(and(eq(previewJobs.status, "done"), sql`${businesses.previewUrl} <> ''`));
  const built = new Map<string, { repaired: boolean }>();
  for (const row of rows) built.set(row.businessId, { repaired: Boolean(row.repaired) || Boolean(built.get(row.businessId)?.repaired) });
  return built;
}

type Sources = {
  jobs: Map<string, PipelineJob>;
  boards: Map<string, BoardFacts>;
  reviews: Map<string, "approved" | "changes">;
  built: Map<string, { repaired: boolean }>;
  flags: Map<string, FlagRow[]>;
  threads: Map<string, ThreadSummary>;
  working: Set<string>;
  abandoned: Set<string>;
  blockers: Map<string, string[]>;
  checkIns: Map<Bot, Date | null>;
  followUpsDue: Set<string>;
};

/** What the business's own row says, before its builds, boards and emails are asked. */
function ownFacts(business: Business) {
  return {
    stage: business.stage,
    hasWebsite: Boolean(business.website) || business.source === "request" || isTest(business),
    reachable: isReachable(business),
    previewUrl: business.previewUrl,
    previewRequested: Boolean(business.previewRequestedAt),
    firstSent: Boolean(business.firstSentAt),
    followedUp: Boolean(business.followUpSentAt),
    opened: Boolean(business.clickedAt),
    paid: Boolean(business.paidAt),
    cancelled: Boolean(business.cancelledAt),
    founderAnswers: business.founderAnswers,
    test: isTest(business) ? { launched: Boolean(business.launchedAt) } : undefined,
  };
}

function jobFacts(job: PipelineJob | null, abandoned: Set<string>): LadderFacts["job"] {
  return job ? { status: job.status, step: job.step, kind: job.kind, note: job.note, abandoned: abandoned.has(job.id), askedByFounder: job.askedByFounder } : null;
}

const boardOf = (boards: BoardFacts | undefined, job: PipelineJob | null) => boardStateOf(Boolean(boards?.waitingId), boards?.decided ?? null, job?.id);

function factsOf(business: Business, sources: Sources): LadderFacts {
  const built = sources.built.get(business.id);
  const thread = sources.threads.get(business.id);
  const job = sources.jobs.get(business.id) ?? null;
  const lastMessage = thread?.lastDirection ?? null;
  return {
    ...ownFacts(business),
    followUpDue: sources.followUpsDue.has(business.id),
    job: jobFacts(job, sources.abandoned),
    board: boardOf(sources.boards.get(business.id), job),
    review: sources.reviews.get(business.id) ?? null,
    builtByRunner: Boolean(built),
    repaired: Boolean(built?.repaired),
    sendBlockers: sources.blockers.get(business.id)?.length ?? 0,
    lastMessage,
    flagged: (sources.flags.get(business.id)?.length ?? 0) > 0,
    requestOpen: lastMessage === "in",
    unanswered: needsFounder({ lastDirection: lastMessage, lastAt: thread?.lastAt ?? null, stage: business.stage, founderAnswers: business.founderAnswers }, sources.checkIns, new Date()),
  };
}

type SinceReader = (business: Business, job: PipelineJob | null, boards: BoardFacts | undefined) => Date | null;

const jobTime: SinceReader = (business, job) => job?.finishedAt ?? job?.createdAt ?? business.updatedAt;

/** When a business got to its step, as well as the database can say. */
const SINCE: Record<Step, SinceReader> = {
  found: (business) => business.createdAt,
  design: (business, job, boards) => boards?.waitingSince ?? job?.createdAt ?? business.updatedAt,
  build: jobTime,
  check: (business) => business.previewBuiltAt ?? business.updatedAt,
  send: (business) => business.previewBuiltAt ?? business.updatedAt,
  emailed: (business) => business.followUpSentAt ?? business.firstSentAt,
  talking: (business) => business.lastContactAt ?? business.repliedAt,
  setting_up: (business) => business.paidAt ?? business.previewBuiltAt,
  live: (business) => business.launchedAt,
  closed: (business) => business.updatedAt,
};

function grouped<Key, Value>(items: Value[], keyOf: (item: Value) => Key | null): Map<Key, Value[]> {
  const groups = new Map<Key, Value[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

async function readSources(): Promise<Sources & { all: Business[]; settings: LadderSettings }> {
  const [all, jobs, boards, reviews, built, flags, threads, runner, queue, settings, checkIns] = await Promise.all([
    (await db()).select().from(businesses).orderBy(desc(businesses.updatedAt)),
    latestJobs(),
    boardFacts(),
    presentReviews(),
    runnerPreviews(),
    flagsOnce(),
    threadsOnce(),
    runnerStatus(),
    queueOnce(),
    runnerSettingsOnce(),
    lastCheckIns(),
  ]);
  const unsent = [...queue.requested, ...queue.firstEmails];
  return {
    all,
    jobs,
    boards,
    reviews,
    built,
    flags: grouped(flags, (row) => row.flag.businessId),
    threads: new Map(threads.map((thread) => [thread.business.id, thread])),
    working: new Set(runner.current.map((job) => job.id)),
    abandoned: new Set(runner.abandoned.map((job) => job.id)),
    blockers: new Map(unsent.map((item) => [item.business.id, item.blockers])),
    checkIns,
    followUpsDue: new Set(queue.followUps.filter((item) => !sendsByItself(item, queue.settings.autoSend)).map((item) => item.business.id)),
    settings: { designBoards: settings.designBoards, autoSend: queue.settings.autoSend },
  };
}

/** The runner takes the most outdated site first; everything else is listed by how long it has been where it is. */
function inOrder(cause: Cause, rows: PipelineRow[]): PipelineRow[] {
  const time = (row: PipelineRow) => row.since?.getTime() ?? 0;
  if (cause === "found_waiting") return [...rows].sort((a, b) => b.business.outdatedScore - a.business.outdatedScore || time(a) - time(b));
  const newestFirst = ["them", "nobody"].includes(causeSpec(cause).holder);
  return [...rows].sort((a, b) => (newestFirst ? time(b) - time(a) : time(a) - time(b)));
}

async function readPipeline() {
  const { all, settings, ...sources } = await readSources();
  const everyRow: PipelineRow[] = all.map((business) => {
    const job = sources.jobs.get(business.id) ?? null;
    const boards = sources.boards.get(business.id);
    const facts = factsOf(business, sources);
    const place = placeOf(facts, settings);
    const beneath = placeOf({ ...facts, flagged: false }, settings);
    return {
      business,
      place,
      beneath,
      job,
      working: Boolean(job && sources.working.has(job.id)),
      boardId: beneath.cause === "design_choose" ? (boards?.waitingId ?? null) : null,
      flags: sources.flags.get(business.id) ?? [],
      sendBlockers: sources.blockers.get(business.id) ?? [],
      since: SINCE[place.step](business, job, boards),
    };
  });
  const rows = everyRow.filter((row) => !isTest(row.business));
  const tests = everyRow.filter((row) => isTest(row.business));
  const bySteps = grouped(rows, (row) => row.place.step);
  const steps = Object.fromEntries(STEPS.map((step) => [step, groupsOf(step, bySteps.get(step) ?? [])])) as Record<Step, StepGroup[]>;
  return { rows, tests, steps, readAt: Date.now() };
}

function groupsOf(step: Step, rows: PipelineRow[]): StepGroup[] {
  const byCause = grouped(rows, (row) => row.place.cause);
  return STEP_CAUSES[step].flatMap((cause) => (byCause.has(cause) ? [{ cause, rows: inOrder(cause, byCause.get(cause)!) }] : []));
}

/**
 * Every business on its step, in groups by cause. Test businesses are apart, in `tests`, so that no step, count or list
 * of real businesses holds one. Read once per request: the layout's badges and the pages share it.
 */
export const pipeline = cache(readPipeline);

export type Pipeline = Awaited<ReturnType<typeof pipeline>>;

export const stepRows = (groups: StepGroup[]): PipelineRow[] => groups.flatMap((group) => group.rows);

const WAITS_FOR_A_CHECK: Cause[] = ["check_repair", "check_held", "check_waiting"];

/**
 * The businesses whose built site waits for a founder's check. One that also has new designs waiting is not among
 * them: its site is about to be replaced, so the founder is asked about the designs alone. A test is among them only
 * when its own review is open.
 */
export async function sitesToCheck(openTest?: string): Promise<string[]> {
  const { rows, tests } = await pipeline();
  return [...rows, ...tests.filter((row) => row.business.id === openTest)].filter((row) => WAITS_FOR_A_CHECK.includes(row.place.cause)).map((row) => row.business.id);
}

/** One business, real or a test, with its place, or null when it's gone. */
export async function pipelineRow(businessId: string): Promise<PipelineRow | null> {
  const { rows, tests } = await pipeline();
  return [...rows, ...tests].find((row) => row.business.id === businessId) ?? null;
}
