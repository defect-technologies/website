import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Bot } from "@/lib/bots";
import { FAILURES_BEFORE_STOP, type FailureStreak, FAULT_STEP, type JobKind, LOG_TAIL_LIMIT, MAX_JOB_FAULTS, NO_FAILURES, RUNNER_ACTOR } from "@/lib/previewJobs";
import { record } from "../activity";
import { raiseFlag } from "../bots/flags";
import { db } from "../db/client";
import { flags, type Business, type PreviewJob } from "../db/schema";
import { diagnose, failureLines } from "./diagnose";
import { updateJob } from "./jobs";
import { runnerSettings, updateRunnerSettings } from "./settings";

export const STOP_HEADLINE = "Builds stopped after three failures in a row";

const FAILED_HEADLINE: Record<JobKind, (name: string) => string> = {
  launch: (name) => `${name} couldn't go live`,
  prepare: (name) => `${name} isn't ready to go live`,
  preview: (name) => `${name}'s new site didn't build`,
};

export async function flagFailure(job: PreviewJob, lead: Business, log: string) {
  const kind = job.kind as JobKind;
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: FAILED_HEADLINE[kind](lead.businessName),
    needs: "fix",
    ...diagnose(log, kind),
    topic: kind === "launch" ? "launch" : "build",
    urgent: false,
    details: `Nothing was deployed. They still see what they saw before.\n\n${failureLines(log)}`,
    options: [],
  });
}

function reasonToStop({ machine, leads }: FailureStreak): string | null {
  if (machine >= FAILURES_BEFORE_STOP) return "The build computer failed three times in a row.";
  return leads.length >= FAILURES_BEFORE_STOP ? "Builds for three different businesses failed in a row." : null;
}

async function raiseStopFlag(log: string) {
  await raiseFlag("runner" satisfies Bot, null, {
    headline: STOP_HEADLINE,
    needs: "fix",
    ask: "Fix the cause below, then press Resume in Settings > Automation.",
    fixer: "either",
    topic: "other",
    urgent: true,
    details: failureLines(log),
    options: [],
  });
}

/** Adds one failure to the streak, and stops all Claude work when the streak is long enough. */
async function countFailure(add: (streak: FailureStreak) => FailureStreak, log: string) {
  const { failureStreak, stopped } = await runnerSettings();
  const streak = add(failureStreak);
  const reason = stopped ? null : reasonToStop(streak);
  const stop = reason ? { stopped: { at: new Date().toISOString(), reason } } : {};
  await updateRunnerSettings({ failureStreak: streak, ...stop }, RUNNER_ACTOR);
  if (reason) await raiseStopFlag(log);
}

export async function recordLeadFailure(leadId: string, log: string) {
  // A build that failed ran to its end, so the computer's faults are no longer in a row.
  await countFailure((streak) => ({ machine: 0, leads: [...new Set([...streak.leads, leadId])] }), log);
}

export async function clearFailureStreak() {
  await updateRunnerSettings({ failureStreak: NO_FAILURES }, RUNNER_ACTOR);
}

type Spend = Partial<Pick<PreviewJob, "tokens" | "minutes" | "apiEquivalentUsd">>;
type Ending = Spend & { faults: number; logTail: string };

async function giveUpOn(job: PreviewJob, lead: Business, ending: Ending) {
  await updateJob(job.id, { status: "failed", step: FAULT_STEP, finishedAt: new Date(), ...ending });
  await record(RUNNER_ACTOR, "stopped a build that kept ending without a result", { businessId: lead.id, detail: failureLines(ending.logTail) });
  await flagFailure(job, lead, ending.logTail);
}

async function putBack(job: PreviewJob, lead: Business, ending: Ending) {
  await updateJob(job.id, { status: "queued", step: "", claimedAt: null, startedAt: null, createdAt: new Date(), ...ending });
  await record(RUNNER_ACTOR, "put a build back after a build computer fault", { businessId: lead.id, detail: failureLines(ending.logTail) });
}

/**
 * A job that ended without a verdict on the business: cut off, a build computer fault, or a claim that threw. It goes
 * to the back of the queue, and fails once it has ended this way MAX_JOB_FAULTS times. A launch uses no Claude, so its
 * faults don't count towards stopping Claude work.
 */
export async function recordMachineFault(job: PreviewJob, lead: Business, log: string, spend: Spend = {}) {
  if (job.kind === "preview") await countFailure((streak) => ({ ...streak, machine: streak.machine + 1 }), log);
  const ending = { ...spend, faults: job.faults + 1, logTail: log.slice(-LOG_TAIL_LIMIT) };
  if (ending.faults >= MAX_JOB_FAULTS) await giveUpOn(job, lead, ending);
  else await putBack(job, lead, ending);
}

/** A founder resumed the builds, so the card that asked for it has nothing left to ask. */
export async function closeRunnerStopFlags(by: string) {
  await (await db())
    .update(flags)
    .set({ status: "closed", note: "Closed itself: builds were resumed.", reviewer: by, resolvedAt: new Date() })
    .where(and(eq(flags.bot, "runner" satisfies Bot), isNull(flags.businessId), eq(flags.headline, STOP_HEADLINE), eq(flags.status, "open")));
}
