import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, max, ne, sql, type SQL } from "drizzle-orm";
import { cache } from "react";
import { DEFAULT_BUILD_MINUTES, DEFAULT_DESIGN_MINUTES, DEFAULT_LAUNCH_MINUTES, etaFor, median, queueStarts, SHORTEST_WHOLE_BUILD_MINUTES, splitActive, type Eta, type QueueStart, type UsualMinutes } from "@/lib/buildStatus";
import { BOARDS_STEP, changesBuiltPreview, FINISHED_JOB_STATUSES } from "@/lib/previewJobs";
import { db } from "../db/client";
import { businesses, previewJobs, type PreviewJob } from "../db/schema";
import { takesChoice } from "../boards/store";
import { jobWaitsForAddress } from "../leads/reachable";
import { notCancelledBeforeLaunch, queueOrder, redrawWaits } from "./jobs";
import { runnerSettingsOnce } from "../requestCache";

export type JobRow = PreviewJob & { businessName: string };
/** A job the runner has or will have, and whether it stops at three designs instead of building the site. */
type UnfinishedJob = JobRow & { drawing: boolean; clientCancelled: boolean };
export type CurrentBuild = UnfinishedJob & { eta: Eta };
export type QueuedBuild = UnfinishedJob & QueueStart;

const withName = { job: previewJobs, businessName: businesses.businessName };
const flatten = (rows: { job: PreviewJob; businessName: string }[]): JobRow[] => rows.map(({ job, businessName }) => ({ ...job, businessName }));

type JobFacts = { job: PreviewJob; previewUrl: string; hasChoice: boolean; redraws: boolean };

/** Whether the job stops at three designs, decided the way a claim decides it (designAndRepairFor in api.ts). */
function drawsDesigns({ job, previewUrl, hasChoice, redraws }: JobFacts, designBoards: boolean): boolean {
  if (job.kind !== "preview" || hasChoice) return false;
  return redraws || (designBoards && !changesBuiltPreview(job.note, previewUrl));
}

/** Unfinished jobs, without those that wait for an address: no runner takes them, so they have no place in the queue. */
async function unfinishedJobs(): Promise<UnfinishedJob[]> {
  const { designBoards } = await runnerSettingsOnce();
  const rows = await (await db())
    .select({ ...withName, previewUrl: businesses.previewUrl, hasChoice: takesChoice, redraws: sql<boolean>`${redrawWaits}`, clientCancelled: sql<boolean>`not ${notCancelledBeforeLaunch}` })
    .from(previewJobs)
    .innerJoin(businesses, eq(previewJobs.businessId, businesses.id))
    .where(and(inArray(previewJobs.status, ["claimed", "running", "queued"]), sql`not ${jobWaitsForAddress}`))
    .orderBy(...queueOrder)
    .limit(400);
  return rows.map((row) => ({ ...row.job, businessName: row.businessName, clientCancelled: row.clientCancelled, drawing: drawsDesigns(row, designBoards) }));
}

/** Finished builds, newest first. The tie-breaks keep a row on one page while pages are turned. */
export async function finishedJobs(limit: number, offset = 0, matching?: SQL): Promise<JobRow[]> {
  const rows = await (await db())
    .select(withName)
    .from(previewJobs)
    .innerJoin(businesses, eq(previewJobs.businessId, businesses.id))
    .where(and(inArray(previewJobs.status, [...FINISHED_JOB_STATUSES]), matching))
    .orderBy(sql`${previewJobs.finishedAt} desc nulls last`, desc(previewJobs.createdAt), asc(previewJobs.id))
    .limit(limit)
    .offset(offset);
  return flatten(rows);
}

/** The middle length of the last 20 finished preview jobs that match. */
async function medianMinutes(matching: SQL | undefined): Promise<number | null> {
  const rows = await (await db())
    .select({ minutes: previewJobs.minutes })
    .from(previewJobs)
    .where(and(eq(previewJobs.status, "done"), eq(previewJobs.kind, "preview"), matching))
    .orderBy(desc(previewJobs.finishedAt))
    .limit(20);
  return median(rows.map((row) => row.minutes ?? 0));
}

/** A launch whose work was done ahead of time finishes in seconds, which says nothing about how long the work takes. */
const SHORTEST_LAUNCH_SECONDS = 15;

/** The middle length of the last 20 launches. The runner reports no minutes for one, so it is counted from start to finish. */
async function medianLaunchMinutes(): Promise<number | null> {
  const rows = await (await db())
    .select({ minutes: sql<number>`extract(epoch from ${previewJobs.finishedAt} - ${previewJobs.startedAt})::float / 60` })
    .from(previewJobs)
    .where(and(eq(previewJobs.status, "done"), inArray(previewJobs.kind, ["launch", "prepare"]), sql`${previewJobs.finishedAt} - ${previewJobs.startedAt} > make_interval(secs => ${SHORTEST_LAUNCH_SECONDS})`))
    .orderBy(desc(previewJobs.finishedAt))
    .limit(20);
  return median(rows.map((row) => row.minutes));
}

/** What a whole build, a job that draws designs and a launch usually take. Repairs are none of them. */
async function usualMinutes(): Promise<UsualMinutes> {
  const [build, designs, launch] = await Promise.all([
    medianMinutes(and(ne(previewJobs.step, BOARDS_STEP), eq(previewJobs.repair, false), gte(previewJobs.minutes, SHORTEST_WHOLE_BUILD_MINUTES))),
    medianMinutes(and(eq(previewJobs.step, BOARDS_STEP), gt(previewJobs.minutes, 0))),
    medianLaunchMinutes(),
  ]);
  return { build: Math.round(build ?? DEFAULT_BUILD_MINUTES), designs: Math.round(designs ?? DEFAULT_DESIGN_MINUTES), launch: Math.max(1, Math.round(launch ?? DEFAULT_LAUNCH_MINUTES)) };
}

/** When each runner last finished a job. A runner that finished one after claiming another has abandoned the other. */
async function lastFinishedByRunner(): Promise<Map<string, Date>> {
  const rows = await (await db())
    .select({ runnerName: previewJobs.runnerName, at: max(previewJobs.finishedAt) })
    .from(previewJobs)
    .where(isNotNull(previewJobs.finishedAt))
    .groupBy(previewJobs.runnerName);
  return new Map(rows.filter((row) => row.at).map((row) => [row.runnerName, row.at as Date]));
}

/** What the preview runner is doing: the build in progress, the queue with start estimates, abandoned jobs and its last result. */
async function readStatus() {
  const [unfinished, [lastFinished], usual, finished] = await Promise.all([
    unfinishedJobs(),
    finishedJobs(1),
    usualMinutes(),
    lastFinishedByRunner(),
  ]);
  const untaken = unfinished.filter((job) => job.status === "queued");
  const queued = untaken.filter((job) => !job.clientCancelled);
  const active = unfinished.filter((job) => job.status !== "queued");
  const now = Date.now();
  const { current, abandoned } = splitActive(active, finished);
  const building: CurrentBuild[] = current.map((job) => ({ ...job, eta: etaFor(job, usual, now) }));
  const starts = queueStarts(queued, building, usual, now);
  return {
    current: building,
    queue: queued.map((job, index): QueuedBuild => ({ ...job, ...starts[index] })),
    /** Launches of clients who cancelled before their site went live. No runner takes one until the client comes back. */
    onHold: untaken.filter((job) => job.clientCancelled),
    abandoned,
    lastFinished,
    minutes: usual.build,
    now,
  };
}

/** Read once per request: the layout's Builds dot, Today and the Builds page all use it. */
export const runnerStatus = cache(readStatus);

export type RunnerStatus = Awaited<ReturnType<typeof runnerStatus>>;

/** The active build for one lead with its ETA, or null, for the site page. */
export function buildFor(status: RunnerStatus, businessId: string): { kind: "current"; job: CurrentBuild } | { kind: "queued"; job: QueuedBuild; position: number } | { kind: "abandoned"; job: JobRow } | null {
  const current = status.current.find((job) => job.businessId === businessId);
  if (current) return { kind: "current", job: current };
  const position = status.queue.findIndex((job) => job.businessId === businessId);
  if (position >= 0) return { kind: "queued", job: status.queue[position], position: position + 1 };
  const abandoned = status.abandoned.find((job) => job.businessId === businessId);
  return abandoned ? { kind: "abandoned", job: abandoned } : null;
}
