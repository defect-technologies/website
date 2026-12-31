import type { PreviewJob } from "@/server/db/schema";
import { BOT_LABEL, type Bot } from "./bots";
import { founderName } from "./founders";
import { type JobKind, LAUNCHES_AT_ONCE } from "./previewJobs";

/** Used for ETAs until a few builds have finished with a recorded duration. */
export const DEFAULT_BUILD_MINUTES = 60;

/** The same for a job that stops at three designs. */
export const DEFAULT_DESIGN_MINUTES = 15;

/** The same for putting a finished site live. */
export const DEFAULT_LAUNCH_MINUTES = 10;

/**
 * A build that reports less than this was resumed partway and reports only its last stretch, so its length says nothing
 * about a whole build. Counting them, and jobs that only draw designs, made the usual build five minutes (30 December).
 */
export const SHORTEST_WHOLE_BUILD_MINUTES = 15;

/** How long each kind of the runner's jobs usually takes. */
export type UsualMinutes = { build: number; designs: number; launch: number };

type JobShape = { drawing: boolean; kind?: string };

/** Work for the lanes that launch: a launch, or a site got ready for one. */
export const isLaunch = (job: { kind?: string }) => job.kind === "launch" || job.kind === "prepare";

export function usualMinutesOf(job: JobShape, usual: UsualMinutes): number {
  if (isLaunch(job)) return usual.launch;
  return job.drawing ? usual.designs : usual.build;
}

export type StepParts = { done: number; total: number; words: string };

/** "4/6 Designing and building with Claude (this takes a while)" is step 4 of 6, "Designing and building with Claude". */
export function stepParts(step: string): StepParts {
  const match = /^(\d+)\/(\d+)\s+(.*)$/.exec(step.trim());
  const words = (match?.[3] ?? step).replace(/\s*\([^)]*\)\s*$/, "").trim();
  return { done: Number(match?.[1] ?? 0), total: Number(match?.[2] ?? 6), words: words || "Starting up" };
}

/** A job that draws designs stops in step 3 of a build's 6. */
const DESIGN_STEPS = 3;

/**
 * The steps of a job that draws designs. The runner reports no step of its own for the drawing (engine/preview/pipeline.py):
 * its last one stays "3/6 Creating site-…" while the designs are drawn, which takes most of the job.
 */
export function designParts(step: string): StepParts {
  const parts = stepParts(step);
  const drawing = parts.done >= DESIGN_STEPS;
  return { done: Math.min(parts.done, DESIGN_STEPS), total: DESIGN_STEPS, words: drawing ? "Drawing the designs" : parts.words };
}

export const partsOf = (step: string, drawing: boolean): StepParts => (drawing ? designParts(step) : stepParts(step));

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const startOf = (job: Pick<PreviewJob, "startedAt" | "claimedAt" | "createdAt">) => job.startedAt ?? job.claimedAt ?? job.createdAt;

/**
 * Each of the runner's lanes does one job at a time under its own name, so under each name only the newest claimed job can be running, and only
 * if the runner hasn't finished another job since it started. The rest never heard back (the runner restarted
 * mid-build) and are abandoned.
 */
export function splitActive<T extends Pick<PreviewJob, "runnerName" | "startedAt" | "claimedAt" | "createdAt">>(active: T[], lastFinished = new Map<string, Date>()): { current: T[]; abandoned: T[] } {
  const newest = new Map<string, T>();
  for (const job of active) {
    const seen = newest.get(job.runnerName);
    if (!seen || startOf(job) > startOf(seen)) newest.set(job.runnerName, job);
  }
  const current = [...newest.values()].filter((job) => !(lastFinished.get(job.runnerName) && lastFinished.get(job.runnerName)! > startOf(job)));
  return { current, abandoned: active.filter((job) => !current.includes(job)) };
}

export type Eta = { startedAt: Date; doneAt: Date; late: boolean };

/**
 * Each pipeline step's usual share of a whole build (engine/preview/build_preview.sh): reading the site, the
 * email opener and creating the site are quick, Claude's build is about half, the checks and repairs a tenth,
 * three review rounds with their fixes a third. Estimates from the runner's logs; change them here.
 */
const STEP_SHARES = [0.04, 0.01, 0.03, 0.45, 0.12, 0.35];

/** How much of a usual build is left at this step: the steps after it, and half of the one it's on. */
export function shareLeft(step: string): number {
  const { done } = stepParts(step);
  if (done < 1) return 1;
  const current = STEP_SHARES[done - 1] ?? 0;
  return STEP_SHARES.slice(done).reduce((sum, share) => sum + share, 0) + current / 2;
}

/**
 * When the current build should finish: now plus what's usually left from the step it's on. Counting from its
 * start gave a resumed build at its last check an hour more than it had left (Talin Market, 14 October).
 */
export function etaFor(job: Pick<PreviewJob, "startedAt" | "claimedAt" | "createdAt" | "step"> & JobShape, usual: UsualMinutes, now: number): Eta {
  const startedAt = startOf(job);
  const minutes = usualMinutesOf(job, usual);
  // The step shares are a whole build's. A launch has steps of its own, and a job that draws designs spends most of its time in one, so both count from their start.
  const doneAt = job.drawing || isLaunch(job) ? new Date(Math.max(now, startedAt.getTime() + minutes * 60_000)) : new Date(now + shareLeft(job.step ?? "") * minutes * 60_000);
  return { startedAt, doneAt, late: now - startedAt.getTime() > minutes * 1.5 * 60_000 };
}

export type QueueStart = {
  startsAt: Date;
  /** The job right ahead, when the current one runs long: nobody knows when that ends, so a clock time would be wrong. */
  after: string | null;
};

type InWork = { businessName: string; eta: Eta; kind?: string };
type Waiting = { businessName: string } & JobShape;

/** When each queued job should start. Launches have lanes of their own, so they and the builds don't wait for each other. */
export function queueStarts(queued: Waiting[], current: InWork[], usual: UsualMinutes, now: number): QueueStart[] {
  const launching = current.filter(isLaunch);
  const launches = startsInTurn(queued.filter(isLaunch), launching.length < LAUNCHES_AT_ONCE ? [] : launching, usual, now);
  const builds = startsInTurn(queued.filter((job) => !isLaunch(job)), current.filter((job) => !isLaunch(job)), usual, now);
  return queued.map((job) => (isLaunch(job) ? launches : builds).shift()!);
}

/** When each queued job should start: after what's left of the current job, then after the usual length of each job ahead of it. */
function startsInTurn(queued: Waiting[], current: InWork[], usual: UsualMinutes, now: number): QueueStart[] {
  const last = current.reduce<InWork | null>((latest, job) => (!latest || job.eta.doneAt > latest.eta.doneAt ? job : latest), null);
  const late = Boolean(last?.eta.late);
  let time = Math.max(now, last?.eta.doneAt.getTime() ?? now);
  let ahead = last?.businessName ?? null;
  return queued.map((job) => {
    const start = { startsAt: new Date(time), after: late ? ahead : null };
    time += usualMinutesOf(job, usual) * 60_000;
    ahead = job.businessName;
    return start;
  });
}

/** Who asked for a job, as a sentence's subject; null when the admin queued it by itself. */
function requester(actor: string): string | null {
  if (actor === "bot:runner") return null;
  if (actor.startsWith("bot:")) return `The ${BOT_LABEL[actor.slice("bot:".length) as Bot] ?? "unknown"} bot`;
  if (actor.toLowerCase().startsWith("claude")) return "Claude";
  if (!actor.includes("@")) return actor;
  const name = founderName(actor);
  if (name !== actor) return name;
  const local = actor.split("@")[0].split(/[._-]/)[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
}

const JOB_NOUN: Record<JobKind, string> = { preview: "preview", launch: "launch", prepare: "launch" };

/**
 * How a job came to be, as a sentence: "Claude queued this preview with notes for the builder." or "Queued again
 * automatically after a failed build." The note itself is the line's tooltip.
 */
export function requestSentence(job: Pick<PreviewJob, "requestedBy" | "kind" | "note">): string {
  const what = JOB_NOUN[job.kind as JobKind] ?? "preview";
  const who = requester(job.requestedBy);
  if (!who) return job.note ? "Queued again automatically after a failed build." : `Queued automatically as a new lead's ${what}.`;
  return `${who} queued this ${what}${job.note ? " with notes for the builder" : ""}.`;
}

const BUSINESS_TIME_ZONE = "America/Los_Angeles";
const calendarDay = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayThisYear = new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TIME_ZONE, weekday: "short", month: "short", day: "numeric" });
const dayOtherYear = new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TIME_ZONE, weekday: "short", month: "short", day: "numeric", year: "numeric" });
const DAY_MS = 86_400_000;

function dayLabel(date: Date, now: number): string {
  const day = calendarDay.format(date);
  if (day === calendarDay.format(now)) return "Today";
  if (day === calendarDay.format(now - DAY_MS)) return "Yesterday";
  return (day.slice(0, 4) === calendarDay.format(now).slice(0, 4) ? dayThisYear : dayOtherYear).format(date);
}

/** Splits a newest-first list of finished builds into the days they finished on, in the business's time zone. */
export function jobsByDay<Job extends { finishedAt: Date | null; createdAt: Date }>(jobs: Job[], now: number): { label: string; jobs: Job[] }[] {
  const days: { label: string; jobs: Job[] }[] = [];
  for (const job of jobs) {
    const label = dayLabel(job.finishedAt ?? job.createdAt, now);
    const latest = days[days.length - 1];
    if (latest?.label === label) latest.jobs.push(job);
    else days.push({ label, jobs: [job] });
  }
  return days;
}
