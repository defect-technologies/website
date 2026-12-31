import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { Bot } from "@/lib/bots";
import { planHasEnded } from "@/lib/cancellation";
import type { LaunchRecord } from "@/lib/launchRecords";
import { REDRAWN, REDRAWN_PREFIX, REPLACED, REVISE_PREFIX } from "@/lib/boards";
import { ACTIVE_JOB_STATUSES, BOARDS_STEP, type BuiltPreview, FAULT_STEP, founderNote, LAUNCHES_AT_ONCE, type JobKind, joinNotes, NOT_BUILT_STEPS, type PreviewJobStatus, RETRY_NOTE } from "@/lib/previewJobs";
import { record } from "../activity";
import { db, type Db } from "../db/client";
import { env } from "../env";
import { businesses, designBoards, previewJobs, type Business, type PreviewJob } from "../db/schema";
import { launchHostOf } from "../integrations/domain";
import { businessById, updateBusiness } from "../leads/businesses";
import { jobWaitsForAddress, reachable } from "../leads/reachable";
import { jobOfTurnedAway } from "../leads/turnedAway";
import { PACIFIC_MIDNIGHT as LA_MIDNIGHT } from "../outreach/pacificDay";

/** `noted`: a job was already active, and it or the build after it carries the note. */
export type RequestResult = { job: PreviewJob; created: boolean; noted: boolean };

export async function activeJobFor(businessId: string): Promise<PreviewJob | null> {
  const [job] = await (await db())
    .select()
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), inArray(previewJobs.status, [...ACTIVE_JOB_STATUSES])));
  return job ?? null;
}

const REQUEST_ACTION: Record<JobKind, (note: string) => string> = {
  preview: (note) => (note ? "requested a preview rebuild" : "requested a preview"),
  launch: () => "requested a launch",
  prepare: () => "queued a site to be got ready to go live",
};

/** Whether a note already stands in these notes as a part of its own, as after a double tap or a bot's second try. */
const carries = (notes: string, note: string) => `\n\n${notes}\n\n`.includes(`\n\n${note}\n\n`);

const appended = (column: typeof previewJobs.note | typeof previewJobs.nextNote, note: string) => sql`concat_ws(E'\\n\\n', nullif(${column}, ''), ${note}::text)`;

const isByFounder = (requestedBy: string) => env.founderEmails().includes(requestedBy.trim().toLowerCase());

/**
 * A founder asks for a build that the runner already picked by itself: the job is theirs from then on, so it is not
 * skipped. A job with a note keeps its asker, because the note says who the build is for and it is never skipped.
 */
async function takeOver(existing: PreviewJob, requestedBy: string): Promise<PreviewJob> {
  const pickedByRunner = existing.kind === "preview" && !isByFounder(existing.requestedBy) && !founderNote(existing.note);
  if (!pickedByRunner || !isByFounder(requestedBy)) return existing;
  const [job] = await (await db()).update(previewJobs).set({ requestedBy }).where(eq(previewJobs.id, existing.id)).returning();
  await record(requestedBy, "asked for the build that was on its way", { businessId: existing.businessId });
  return job ?? existing;
}

/**
 * Adds a note to the lead's active job. A preview build that no runner has taken yet is built with it. Any other job
 * keeps it apart, and it is built right after (followUp.ts). A founder's request stays theirs when someone else adds to it.
 */
async function keepNote(existing: PreviewJob, lead: Business, requestedBy: string, note: string, kind: JobKind): Promise<RequestResult> {
  if (kind === "preview" && !note) return { job: await takeOver(existing, requestedBy), created: false, noted: false };
  const unchanged = { job: existing, created: false };
  if (kind !== "preview") return { ...unchanged, noted: false };
  if (carries(existing.note, note) || carries(existing.nextNote, note)) return { ...unchanged, noted: true };
  const untaken = sql`(${previewJobs.status} = 'queued' and ${previewJobs.attempts} = 0 and ${previewJobs.kind} = 'preview')`;
  const staysTheirs = isByFounder(requestedBy) ? sql`false` : inArray(sql`lower(${previewJobs.requestedBy})`, env.founderEmails());
  const [job] = await (await db())
    .update(previewJobs)
    .set({
      note: sql`case when ${untaken} then ${appended(previewJobs.note, note)} else ${previewJobs.note} end`,
      requestedBy: sql`case when ${untaken} and not (${staysTheirs}) then ${requestedBy} else ${previewJobs.requestedBy} end`,
      nextNote: sql`case when ${untaken} then ${previewJobs.nextNote} else ${appended(previewJobs.nextNote, note)} end`,
      nextNoteBy: sql`case when ${untaken} then ${previewJobs.nextNoteBy} else ${requestedBy} end`,
    })
    .where(and(eq(previewJobs.id, existing.id), inArray(previewJobs.status, [...ACTIVE_JOB_STATUSES])))
    .returning();
  if (!job) return requestPreview(lead, requestedBy, note, kind);
  await record(requestedBy, "added a note to the build", { businessId: lead.id, detail: note });
  return { job, created: false, noted: true };
}

/** A launch keeps which preview it is of. A prepare also keeps the host, because its deploy names it. */
function versionToLaunch(lead: Business, kind: JobKind) {
  if (kind === "preview") return {};
  return { result: { approvedPreview: lead.previewUrl, ...(kind === "prepare" ? { host: launchHostOf(lead) } : {}) } };
}

/**
 * Queues a build (or a launch) for the lead, or adds the note to the job already queued or running. The build of a lead
 * with no address stays in the queue, and no runner takes it until someone adds one (leads/reachable.ts).
 */
export async function requestPreview(lead: Business, requestedBy: string, note = "", kind: JobKind = "preview"): Promise<RequestResult> {
  const existing = await activeJobFor(lead.id);
  if (existing) return keepNote(existing, lead, requestedBy, note, kind);
  const [job] = await (await db())
    .insert(previewJobs)
    .values({ businessId: lead.id, requestedBy, note, kind, ...versionToLaunch(lead, kind) })
    .onConflictDoNothing()
    .returning();
  if (!job) {
    const winner = await activeJobFor(lead.id);
    return winner ? keepNote(winner, lead, requestedBy, note, kind) : requestPreview(lead, requestedBy, note, kind);
  }
  if (kind === "preview") await updateBusiness(lead.id, { previewRequestedAt: new Date(), previewRequestedBy: requestedBy });
  await record(requestedBy, REQUEST_ACTION[kind](note), { businessId: lead.id, detail: note });
  return { job, created: true, noted: false };
}

/** Builds the lead's preview again. After a failed build it carries that build's notes. A lead with a job already active is left alone. */
export async function retryBuild(lead: Business, requestedBy: string): Promise<void> {
  if (await activeJobFor(lead.id)) return;
  const last = await latestJob(lead.id, "preview");
  const note = last?.status === "failed" ? joinNotes(founderNote(last.note), founderNote(last.nextNote), RETRY_NOTE) : "";
  await requestPreview(lead, requestedBy, note);
}

/** Why the lead's site can't launch yet, or null when it can. */
export function launchBlocker(lead: Business): string | null {
  if (!lead.paidAt) return "This lead hasn't paid, so its site can't launch.";
  if (!lead.previewUrl) return "This lead has no built preview to launch yet.";
  if (planHasEnded(lead)) return "Their plan has ended, so the site can't launch.";
  if (lead.cancelledAt && !lead.launchedAt) return "They cancelled their plan. Resume it in Stripe to launch their site.";
  return null;
}

/** The preview address a launch was queued with, which is the one the owner had seen. Empty for a job queued without one. */
export function approvedPreviewOf(job: PreviewJob | null): string {
  return (job?.result as { approvedPreview?: string } | null)?.approvedPreview ?? "";
}

/** A job still going comes first, then the one that ended last. A retry moved to the front of the queue is dated back, so creation dates don't say which job is newest. The id decides between jobs of the same moment, so every query picks the same one. */
export const newestFirst = [
  sql`${previewJobs.status} in ('queued', 'claimed', 'running') desc`,
  sql`coalesce(${previewJobs.finishedAt}, ${previewJobs.createdAt}) desc`,
  desc(previewJobs.createdAt),
  desc(previewJobs.id),
];

export const AUTO_QUEUE_ACTOR = "auto-queue";

/** Who asks through POST /api/engine/queue when the call names nobody: Claude, working on a flag. */
export const CLAUDE_ACTOR = "claude";

/**
 * Who queues a build that no founder asked for: the runner's own queue, the Outreach bot when founders let it, and
 * Claude. Claude's note already makes the builder build, so its job needs no founder behind it.
 */
const AUTOMATIC_PICKERS = [AUTO_QUEUE_ACTOR, CLAUDE_ACTOR, "bot:outreach" satisfies `bot:${Bot}`];

/**
 * Who each business's builds are for: the founder who asked last, or the automatic pick that came after. The jobs that
 * follow a request (a designer's choice, the runner's retry) belong to it, so they don't count here.
 */
export function buildsAskedBy(database: Db) {
  const asker = sql<string>`lower(${previewJobs.requestedBy})`;
  return database
    .selectDistinctOn([previewJobs.businessId], { businessId: previewJobs.businessId, byFounder: sql<boolean>`${inArray(asker, env.founderEmails())}`.as("by_founder") })
    .from(previewJobs)
    .where(and(eq(previewJobs.kind, "preview"), inArray(asker, [...env.founderEmails(), ...AUTOMATIC_PICKERS])))
    .orderBy(previewJobs.businessId, ...newestFirst)
    .as("asked");
}

/** Whether a founder asked for the build this job belongs to. */
export async function askedByFounder(job: PreviewJob): Promise<boolean> {
  if (job.kind !== "preview") return false;
  const database = await db();
  const asked = buildsAskedBy(database);
  const [row] = await database.select({ byFounder: asked.byFounder }).from(asked).where(eq(asked.businessId, job.businessId));
  return row?.byFounder ?? false;
}

export type LaunchResult = { projectId: string; liveUrl: string; records: LaunchRecord[]; approvedPreview?: string };

/** What the lead's newest successful launch reported. A queued or failed relaunch leaves it standing. */
export async function lastLaunch(businessId: string): Promise<{ finishedAt: Date | null; result: LaunchResult; kitVersion: string } | null> {
  const [job] = await (await db())
    .select({ finishedAt: previewJobs.finishedAt, result: previewJobs.result, kitVersion: previewJobs.kitVersion })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.kind, "launch"), eq(previewJobs.status, "done")))
    .orderBy(...newestFirst)
    .limit(1);
  return job?.result ? { finishedAt: job.finishedAt, result: job.result as LaunchResult, kitVersion: job.kitVersion } : null;
}

/** The kit the live site was last launched on. Empty for a site launched by hand, or by a runner that reported none. */
export async function launchedKit(businessId: string | null): Promise<string> {
  return businessId ? ((await lastLaunch(businessId))?.kitVersion ?? "") : "";
}

/** Whether this address is a preview that a finished build of this lead reported, after `since` when given. */
export async function builtPreview(businessId: string, url: string, since?: Date): Promise<boolean> {
  if (!url) return false;
  const [job] = await (await db())
    .select({ id: previewJobs.id })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.status, "done"), eq(previewJobs.previewUrl, url), since && gt(previewJobs.finishedAt, since)))
    .limit(1);
  return Boolean(job);
}

/** The newest finished build that reported this preview address. */
export async function previewBuiltBy(businessId: string, url: string): Promise<{ finishedAt: Date | null } | null> {
  const [job] = await (await db())
    .select({ finishedAt: previewJobs.finishedAt })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.status, "done"), eq(previewJobs.previewUrl, url)))
    .orderBy(...newestFirst)
    .limit(1);
  return job ?? null;
}

/** The lead's most recent job of this kind, finished or not. */
export async function latestJob(businessId: string, kind: JobKind): Promise<PreviewJob | null> {
  const [job] = await (await db())
    .select()
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.kind, kind)))
    .orderBy(...newestFirst)
    .limit(1);
  return job ?? null;
}

/** The lead's present preview with the kit the runner built it on: empty when no reported build made it. */
export async function builtPreviewOf(lead: Business): Promise<BuiltPreview> {
  if (!lead.previewUrl) return { previewUrl: "", kitVersion: "" };
  const [job] = await (await db())
    .select({ kitVersion: previewJobs.kitVersion })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, lead.id), eq(previewJobs.status, "done"), eq(previewJobs.previewUrl, lead.previewUrl)))
    .orderBy(desc(previewJobs.finishedAt))
    .limit(1);
  return { previewUrl: lead.previewUrl, kitVersion: job?.kitVersion ?? "" };
}

/** Failed builds since the lead's last successful one. */
export async function failuresInARow(businessId: string): Promise<number> {
  const jobs = await (await db())
    .select({ status: previewJobs.status })
    .from(previewJobs)
    // A skipped build isn't a failure: the runner chose not to build. A job that only made boards isn't a success either.
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.kind, "preview"), inArray(previewJobs.status, ["done", "failed"]), notInArray(previewJobs.step, [...NOT_BUILT_STEPS, BOARDS_STEP, FAULT_STEP])))
    .orderBy(...newestFirst)
    .limit(10);
  const firstSuccess = jobs.findIndex((job) => job.status === "done");
  return firstSuccess === -1 ? jobs.length : firstSuccess;
}

/** The new lead most worth a preview: never requested, has a website and an email, highest outdated score first. */
/** How many leads are waiting for the runner to queue them by itself (the same leads nextLeadToBuild picks from). */
export async function leadsWaitingToBuild(): Promise<number> {
  const [row] = await (await db())
    .select({ count: sql<number>`count(*)::int` })
    .from(businesses)
    .where(and(eq(businesses.stage, "new"), ne(businesses.website, ""), ne(businesses.email, ""), reachable, eq(businesses.previewUrl, ""), isNull(businesses.previewRequestedAt)));
  return row?.count ?? 0;
}

export async function nextLeadToBuild(): Promise<Business | null> {
  const [lead] = await (await db())
    .select()
    .from(businesses)
    .where(and(eq(businesses.stage, "new"), ne(businesses.website, ""), ne(businesses.email, ""), reachable, eq(businesses.previewUrl, ""), isNull(businesses.previewRequestedAt)))
    .orderBy(desc(businesses.outdatedScore), asc(businesses.createdAt))
    .limit(1);
  return lead ?? null;
}

/** Queues the next lead's preview, so an empty queue never leaves the runner idle. Returns the job it queued. */
export async function autoQueueNext(): Promise<PreviewJob | null> {
  const lead = await nextLeadToBuild();
  if (!lead) return null;
  const request = await requestPreview(lead, AUTO_QUEUE_ACTOR);
  return request.created ? request.job : null;
}

/**
 * New sites started (or claimed) since midnight in Los Angeles: first builds, redesigns and their retries. The cap they
 * count against keeps the runner from spending Claude's usage on new sites around the clock.
 */
export async function buildsToday(): Promise<number> {
  const [row] = await (await db())
    .select({ count: sql<number>`count(*)::int` })
    .from(previewJobs)
    // A skip takes a minute and builds nothing, so it doesn't use up a build. Neither does a job that only made boards,
    // nor a repair of a built site, which makes the notes' changes and builds nothing new.
    .where(and(eq(previewJobs.kind, "preview"), eq(previewJobs.repair, false), notInArray(previewJobs.step, [...NOT_BUILT_STEPS, BOARDS_STEP]), gte(sql`coalesce(${previewJobs.startedAt}, ${previewJobs.claimedAt})`, LA_MIDNIGHT)));
  return row?.count ?? 0;
}

/** What today's finished builds would have cost at API prices, failed ones included, in dollars. */
export async function spentToday(): Promise<number> {
  const [row] = await (await db())
    .select({ usd: sql<number>`coalesce(sum(${previewJobs.apiEquivalentUsd}), 0)::float` })
    .from(previewJobs)
    .where(gte(previewJobs.finishedAt, LA_MIDNIGHT));
  return row?.usd ?? 0;
}

const claimedBy = (runnerName: string) => ({ status: "claimed" as const, claimedAt: new Date(), runnerName, attempts: sql`${previewJobs.attempts} + 1` });

/**
 * Which queued jobs a claim takes. "asked" is work someone is waiting on: a choice to build, a note, a retry, a
 * launch. "redraw" is new designs a founder asked for, three new ones or revisions of one, which build nothing.
 */
export type QueuedWork = "asked" | "redraw";

/** The lead's newest board was decided this way, and nothing has acted on it yet. */
const newestBoardDecided = (decision: ReturnType<typeof sql>) =>
  sql`exists (select 1 from ${designBoards} decided where decided.business_id = ${previewJobs.businessId} and decided.chosen_at is not null and ${decision}
    and not exists (select 1 from ${designBoards} newer where newer.business_id = decided.business_id and newer.created_at > decided.created_at))`;

/** Every way a board is drawn again (src/lib/boards.ts): three new, with or without a selected option, Redraw all, or a revision. */
export const redrawWaits = newestBoardDecided(
  sql`(decided.chosen_letter in (${REDRAWN}, ${REPLACED}) or starts_with(decided.chosen_letter, ${REDRAWN_PREFIX}) or starts_with(decided.chosen_letter, ${REVISE_PREFIX}))`,
);

const queuedWorkIs = (work: QueuedWork) => (work === "redraw" ? redrawWaits : sql`not ${redrawWaits}`);

/** The order queued work is taken in: a launch is for a client who has paid, so it goes before every preview. */
export const queueOrder = [sql`${previewJobs.kind} = 'launch' desc`, asc(previewJobs.createdAt)];

/** Whether as many sites are going live now as the runner launches at once, so a newly queued launch waits for one of them. */
export async function launchesAreFull(): Promise<boolean> {
  const running = await (await db())
    .select({ id: previewJobs.id })
    .from(previewJobs)
    .where(and(inArray(previewJobs.kind, ["launch", "prepare"]), inArray(previewJobs.status, ["claimed", "running"])))
    .limit(LAUNCHES_AT_ONCE);
  return running.length === LAUNCHES_AT_ONCE;
}

/** A launch queued before the client cancelled waits until they resume. */
export const notCancelledBeforeLaunch = sql`not (${previewJobs.kind} in ('launch', 'prepare') and exists (select 1 from ${businesses} where ${businesses.id} = ${previewJobs.businessId} and ${businesses.cancelledAt} is not null and ${businesses.launchedAt} is null))`;

/**
 * Claims the first queued job of a kind this runner can do, in one statement. A build that waits for an address is left. SKIP LOCKED means two runners
 * polling at once can never both get the same job.
 */
export async function claimNextJob(runnerName: string, kinds: JobKind[] = ["preview"], work: QueuedWork = "asked"): Promise<PreviewJob | null> {
  const kindList = sql.join(kinds.map((kind) => sql`${kind}`), sql`, `);
  const firstQueued = sql`(select ${previewJobs.id} from ${previewJobs} where ${previewJobs.status} = 'queued' and ${previewJobs.kind} in (${kindList}) and ${queuedWorkIs(work)} and ${notCancelledBeforeLaunch} and not ${jobOfTurnedAway} and not ${jobWaitsForAddress} order by ${sql.join(queueOrder, sql`, `)} limit 1 for update skip locked)`;
  const [job] = await (await db())
    .update(previewJobs)
    .set(claimedBy(runnerName))
    .where(and(eq(previewJobs.id, firstQueued), eq(previewJobs.status, "queued")))
    .returning();
  return job ?? null;
}

/** Queued preview jobs, the oldest first: the ones a runner past its daily cap looks through for repairs. */
export async function queuedPreviewJobs(limit = 50): Promise<PreviewJob[]> {
  return (await db())
    .select()
    .from(previewJobs)
    .where(and(eq(previewJobs.status, "queued"), eq(previewJobs.kind, "preview"), sql`not ${jobOfTurnedAway}`, sql`not ${jobWaitsForAddress}`))
    .orderBy(asc(previewJobs.createdAt))
    .limit(limit);
}

/** Claims this one queued job, unless another runner got to it first. */
export async function claimJob(runnerName: string, jobId: string): Promise<PreviewJob | null> {
  const [job] = await (await db())
    .update(previewJobs)
    .set(claimedBy(runnerName))
    .where(and(eq(previewJobs.id, jobId), eq(previewJobs.status, "queued"), sql`not ${jobOfTurnedAway}`))
    .returning();
  return job ?? null;
}

export const notBeingReported = or(isNull(previewJobs.reportingAt), lt(previewJobs.reportingAt, sql`now() - interval '5 minutes'`));

/** Takes the job for one report at a time. Null while another report of it is being applied, or once it has ended. */
export async function lockReport(id: string): Promise<PreviewJob | null> {
  const [job] = await (await db())
    .update(previewJobs)
    .set({ reportingAt: sql`now()` })
    .where(and(eq(previewJobs.id, id), inArray(previewJobs.status, ["claimed", "running"]), notBeingReported))
    .returning();
  return job ?? null;
}

export async function releaseReport(id: string): Promise<void> {
  await updateJob(id, { reportingAt: null });
}

/**
 * Each lane of a runner has its own name and does one job at a time, so when it asks for the next one, any job still claimed or running under its
 * name was cut off (the runner was killed before it could report). Talin Market's build sat "running" for a day after
 * one (13 October).
 */
export async function orphanedJobs(runnerName: string): Promise<PreviewJob[]> {
  return (await db())
    .select()
    .from(previewJobs)
    .where(and(eq(previewJobs.runnerName, runnerName), inArray(previewJobs.status, ["claimed", "running"]), notBeingReported));
}

export async function jobById(id: string): Promise<PreviewJob | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [job] = await (await db()).select().from(previewJobs).where(eq(previewJobs.id, id));
  return job ?? null;
}

/**
 * Moves a queued job to the front of its queue: the runner takes the oldest queued job of a kind first, so it is
 * dated just before the oldest one. Putting a job back (settleAbandonedJobAction) dates it now, to the back. False
 * when the job isn't queued any more.
 */
export async function runNext(id: string): Promise<boolean> {
  const [oldest] = await (await db()).select({ at: previewJobs.createdAt }).from(previewJobs).where(eq(previewJobs.status, "queued")).orderBy(asc(previewJobs.createdAt)).limit(1);
  if (!oldest) return false;
  const moved = await (await db())
    .update(previewJobs)
    .set({ createdAt: new Date(oldest.at.getTime() - 1000) })
    .where(and(eq(previewJobs.id, id), eq(previewJobs.status, "queued")))
    .returning({ id: previewJobs.id });
  return moved.length > 0;
}

/**
 * Takes a launch out of the queue before a runner has it. The job is deleted, not failed: the client's portal reads a
 * failed launch as something that went wrong, and offers "make it live" again only when no launch is left. Null when it
 * isn't a launch or a runner has it already.
 */
export async function removeQueuedLaunch(id: string): Promise<PreviewJob | null> {
  const [job] = await (await db())
    .delete(previewJobs)
    .where(and(eq(previewJobs.id, id), eq(previewJobs.kind, "launch"), eq(previewJobs.status, "queued"), eq(previewJobs.attempts, 0)))
    .returning();
  return job ?? null;
}

export async function updateJob(id: string, fields: Partial<PreviewJob>) {
  const [job] = await (await db()).update(previewJobs).set(fields).where(eq(previewJobs.id, id)).returning();
  return job;
}

export async function leadForJob(job: PreviewJob): Promise<Business> {
  const lead = await businessById(job.businessId);
  if (!lead) throw new Error(`Preview job ${job.id} points at a missing lead.`);
  return lead;
}

export function isActive(status: PreviewJobStatus): boolean {
  return (ACTIVE_JOB_STATUSES as readonly string[]).includes(status);
}
