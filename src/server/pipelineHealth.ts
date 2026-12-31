import "server-only";
import { and, eq, gte, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { cache } from "react";
import { isLate } from "@/lib/botWatch";
import { BOARD_LETTERS } from "@/lib/boards";
import { BOT_LABEL, type Bot } from "@/lib/bots";
import { causeSpec, LADDER, type LadderStep, type Step } from "@/lib/ladder";
import { standingOf, type Standing } from "@/lib/standing";
import { BOARDS_STEP, SKIPPED_STEP } from "@/lib/previewJobs";
import { isTest } from "@/lib/testBusiness";
import { lastCheckIns } from "./bots/watch";
import { db } from "./db/client";
import { businesses, designBoards, messages, previewJobs, previewReviews } from "./db/schema";
import { sentToday } from "./outreach/queue";
import { runnerDay } from "./overview";
import { businessesWithWaitingDesigns, pipeline, type PipelineRow, type StepGroup } from "./pipeline";
import { researchSettings } from "./research";
import { outreachSettingsOnce } from "./requestCache";
import { notForATest, notTest } from "./leads/testMark";

export type Tone = "quiet" | "warn" | "bad";

/** Who does a step's work, and how that worker is now. `problem` names what is wrong in two or three words, for the list of steps. */
export type Worker = { name: string; state: string; tone: Tone; problem?: string };

/** A step's problem in a few words. A step that works shows none. */
export type StepNote = { text: string; tone: Exclude<Tone, "quiet"> };

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(date: Date, now: Date): string {
  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 60) return relative.format(-Math.max(minutes, 0), "minute");
  if (minutes < 48 * 60) return relative.format(-Math.round(minutes / 60), "hour");
  return relative.format(-Math.round(minutes / 1440), "day");
}

export function botWorker(bot: Bot, checkIns: Map<Bot, Date | null>, now: Date): Worker {
  const name = `${BOT_LABEL[bot]} bot`;
  if (!checkIns.has(bot)) return { name, state: "It has no key, so it does no work.", tone: "warn", problem: "No bot" };
  const last = checkIns.get(bot);
  if (!last) return { name, state: "It has a key but has never checked in.", tone: "warn", problem: "No check-in" };
  if (isLate(bot, last, now)) return { name, state: `Late: its last check-in was ${ago(last, now)}.`, tone: "warn", problem: "Bot is late" };
  return { name, state: `Its last check-in was ${ago(last, now)}.`, tone: "quiet" };
}

type RunnerFacts = { day: Awaited<ReturnType<typeof runnerDay>>; waiting: number; building: boolean; late: Date | null };

const stoppedWorker = ({ reason }: { reason: string }): Worker => ({ name: "Runner", state: `Stopped. ${reason}`, tone: "bad", problem: "Stopped" });

function designWorker({ day, waiting }: RunnerFacts): Worker {
  if (day.stopped) return stoppedWorker(day.stopped);
  const limit = day.settings.mostDesignsWaiting;
  if (!day.settings.designBoards) return { name: "Runner", state: "Designs are turned off, so a new business goes straight to its build.", tone: "quiet" };
  if (waiting >= limit) return { name: "Runner", state: `${waiting} businesses are waiting for you to pick a design. New ones start once that drops below ${limit}.`, tone: "warn", problem: "Paused until you pick designs" };
  return { name: "Runner", state: `${waiting} of ${limit} businesses are waiting for you to pick a design. New ones pause at ${limit}.`, tone: "quiet" };
}

function buildWorker({ day, building, late }: RunnerFacts, now: Date): Worker {
  const today = `${day.built} of ${day.settings.dailyCap} built today.`;
  if (late) return { name: "Runner", state: `It last checked in ${ago(late, now)}, so it may be offline.`, tone: "bad", problem: "Runner is late" };
  if (day.stopped) return stoppedWorker(day.stopped);
  if (day.pausedUntil) return { name: "Runner", state: `Paused until ${day.pausedUntil.toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" })}: Claude's usage limit. ${today}`, tone: "warn", problem: "Paused" };
  return { name: "Runner", state: `${building ? "Building a site now." : "No site is being built."} ${today}`, tone: "quiet" };
}

async function readWorkers(): Promise<Record<LadderStep, Worker>> {
  const now = new Date();
  const [research, outreach, sent, day, waiting, { rows, tests }, checkIns] = await Promise.all([researchSettings(), outreachSettingsOnce(), sentToday(), runnerDay(), businessesWithWaitingDesigns(), pipeline(), lastCheckIns()]);
  const runnerSeen = checkIns.get("runner");
  const runner: RunnerFacts = { day, waiting, building: [...rows, ...tests].some((row) => row.working && row.place.cause === "building"), late: runnerSeen && isLate("runner", runnerSeen, now) ? runnerSeen : null };
  return {
    found: { name: "Nightly search", state: research.enabled ? `On. ${research.searchesPerNight} searches each night.` : "Off. No new business comes in.", tone: research.enabled ? "quiet" : "warn", problem: "Search is off" },
    design: designWorker(runner),
    build: buildWorker(runner, now),
    check: { name: "You and the designers", state: "A site goes out only after one of you approves it.", tone: "quiet" },
    send: { name: "Auto-send", state: outreach.autoSend ? `On. ${sent} of ${outreach.dailyLimit} sent today.` : "Off. Each email waits for you.", tone: outreach.autoSend ? "quiet" : "warn", problem: "Auto-send is off" },
    emailed: { name: "Follow-up", state: `One follow-up goes out after ${outreach.followUpAfterDays} days.`, tone: "quiet" },
    talking: botWorker("outreach", checkIns, now),
    setting_up: botWorker("onboarding", checkIns, now),
    live: botWorker("client_care", checkIns, now),
  };
}

/** Each step's worker. Read once per request: the ladder and the step page share it. */
export const workers = cache(readWorkers);

const countWhere = (groups: StepGroup[], test: (group: StepGroup) => boolean) => groups.filter(test).reduce((total, group) => total + group.rows.length, 0);

/** The found businesses a held runner would start, the builds a paused runner would take, the people a late bot would answer. */
const WAITS_ON_WORKER: Record<LadderStep, string[]> = {
  found: ["found_waiting"],
  design: ["design_queued"],
  build: ["build_queued", "build_paused"],
  check: [],
  send: ["send_ready"],
  emailed: [],
  talking: ["talking_ours"],
  setting_up: ["setup_working"],
  live: ["live_request"],
};

/** The worker whose trouble holds a step's businesses. A found business is started by the runner, so held designs hold it too. */
function holdingWorker(step: LadderStep, all: Record<LadderStep, Worker>): Worker {
  return step === "found" ? all.design : all[step];
}

/** The worker that has this business now. No bot works on a test, so past its check the runner launches it. */
export function workerOf({ business, place: { step } }: PipelineRow, all: Record<LadderStep, Worker>): Worker | null {
  if (step === "closed") return null;
  return isTest(business) && BOT_STEPS.includes(step) ? all.build : holdingWorker(step, all);
}

/** The steps where a bot answers people. A founder does its work while it is off; the runner's work waits for the runner. */
const BOT_STEPS: Step[] = ["talking", "setting_up", "live"];

/** How a business stands at this moment, with whether the bot that has its work runs. */
export async function standingNow(row: PipelineRow): Promise<Standing> {
  const { step } = row.place;
  if (step === "closed" || row.working || isTest(row.business) || !BOT_STEPS.includes(step)) return standingOf(row);
  return standingOf(row, holdingWorker(step, await workers()).tone !== "quiet");
}

/** What is wrong at a step, the worst first: stuck businesses, then work that waits for a founder, then a worker that doesn't work, then businesses we can't write to. */
export function stepNote(step: LadderStep, groups: StepGroup[], all: Record<LadderStep, Worker>): StepNote | null {
  const stuck = countWhere(groups, (group) => Boolean(causeSpec(group.cause).stuck));
  if (stuck > 0) return { text: `${stuck} stuck`, tone: "bad" };
  if (countWhere(groups, (group) => causeSpec(group.cause).holder === "you") > 0) return { text: "Waits for you", tone: "bad" };
  const worker = holdingWorker(step, all);
  const waiting = countWhere(groups, (group) => WAITS_ON_WORKER[step].includes(group.cause));
  if (worker.tone !== "quiet" && worker.problem && waiting > 0) return { text: worker.problem, tone: "warn" };
  const unreachable = countWhere(groups, (group) => group.cause === "found_no_email");
  return unreachable > 0 ? { text: `${unreachable} without an email`, tone: "warn" } : null;
}

const DAYS = 30;

const tally = async (query: Promise<{ total: number }[]>) => (await query)[0]?.total ?? 0;

const total = sql<number>`count(*)::int`;

/** What each step produced in the last 30 days, as a number and what it counts. */
async function readResults(): Promise<Record<LadderStep, { count: number; label: string }>> {
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000);
  const database = await db();
  const reached = (column: typeof businesses.createdAt | typeof businesses.clickedAt) => tally(database.select({ total }).from(businesses).where(and(gte(column, since), notTest)));
  const builtJobs = and(eq(previewJobs.status, "done"), eq(previewJobs.kind, "preview"), notInArray(previewJobs.step, [SKIPPED_STEP, BOARDS_STEP]), gte(previewJobs.finishedAt, since), notForATest(previewJobs.businessId));
  const spentOnBuilds = and(eq(previewJobs.kind, "preview"), gte(previewJobs.finishedAt, since));
  const [found, designs, [built], [spent], approved, sent, opened, replied, paid, launched] = await Promise.all([
    reached(businesses.createdAt),
    tally(database.select({ total }).from(designBoards).where(and(gte(designBoards.chosenAt, since), inArray(designBoards.chosenLetter, [...BOARD_LETTERS]), notForATest(designBoards.businessId)))),
    database.select({ total }).from(previewJobs).where(builtJobs),
    database.select({ usd: sql<number>`coalesce(sum(${previewJobs.apiEquivalentUsd}), 0)::float` }).from(previewJobs).where(spentOnBuilds),
    tally(database.select({ total }).from(previewReviews).where(and(eq(previewReviews.verdict, "approved"), gte(previewReviews.reviewedAt, since), notForATest(previewReviews.businessId)))),
    tally(database.select({ total }).from(messages).where(and(eq(messages.direction, "out"), inArray(messages.kind, ["first", "requested"]), gte(messages.at, since)))),
    reached(businesses.clickedAt),
    tally(database.select({ total }).from(businesses).where(and(isNotNull(businesses.repliedAt), gte(businesses.repliedAt, since), notTest))),
    tally(database.select({ total }).from(businesses).where(and(isNotNull(businesses.paidAt), gte(businesses.paidAt, since), notTest))),
    tally(database.select({ total }).from(businesses).where(and(isNotNull(businesses.launchedAt), gte(businesses.launchedAt, since), notTest))),
  ]);
  const cost = spent?.usd ? `, $${spent.usd.toFixed(2)} of Claude` : "";
  return {
    found: { count: found, label: "new businesses" },
    design: { count: designs, label: "designs chosen" },
    build: { count: built?.total ?? 0, label: `sites built${cost}` },
    check: { count: approved, label: "sites approved" },
    send: { count: sent, label: "first emails sent" },
    emailed: { count: opened, label: "previews opened" },
    talking: { count: replied, label: "owners replied" },
    setting_up: { count: paid, label: "new clients" },
    live: { count: launched, label: "sites launched" },
  };
}

export const results = cache(readResults);

export type LadderRow = { step: LadderStep; count: number; working: boolean; note: StepNote | null; result: { count: number; label: string } | null };

/** The ladder as Pipeline draws it: each step's count now and its problem, or with `period` what it produced in 30 days. */
export async function ladderRows(withResults: boolean): Promise<{ rows: LadderRow[]; closed: number }> {
  const [{ steps }, all, produced] = await Promise.all([pipeline(), workers(), withResults ? results() : null]);
  const rows = LADDER.map((step) => ({
    step,
    count: countWhere(steps[step], () => true),
    working: steps[step].some((group) => group.rows.some((row) => row.working)),
    note: stepNote(step, steps[step], all),
    result: produced?.[step] ?? null,
  }));
  return { rows, closed: countWhere(steps.closed, () => true) };
}
