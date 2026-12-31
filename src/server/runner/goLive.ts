import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Bot } from "@/lib/bots";
import { isTest } from "@/lib/testBusiness";
import { ACTIVE_JOB_STATUSES, RUNNER_ACTOR } from "@/lib/previewJobs";
import { record } from "../activity";
import { closeFlagsOn, raiseFlag } from "../bots/flags";
import { db } from "../db/client";
import { businesses, previewJobs, type Business, type PreviewJob } from "../db/schema";
import { launchHostOf } from "../integrations/domain";
import { updateBusiness } from "../leads/businesses";
import { saveLaunchedSite } from "../sites/clientSites";
import { prepareDomain } from "../sites/domainCare";
import { activeJobFor, approvedPreviewOf, launchBlocker, notBeingReported, requestPreview, updateJob, type LaunchResult, type RequestResult } from "./jobs";

/**
 * How a client's site goes live in seconds. Once a client has paid, the runner does all of a launch's work ahead of
 * time (a "prepare" job): it checks the site, sets up its project and deploys it at an address nobody has been given.
 * When the owner presses "make it live", the admin only has to finish that launch. A site that isn't ready, or whose
 * version or domain changed since, is launched by the runner as before.
 */

const ACTOR = RUNNER_ACTOR;

/** What the runner reports of a launch, with what a founder should look at on the site. */
type ReportedLaunch = Omit<LaunchResult, "approvedPreview"> & { notes?: string[] };
type PreparedLaunch = ReportedLaunch & { approvedPreview: string; host: string };

/** The address the site answers on: the owner's domain once they connect it, or the free defect.tech address. */
function liveAddress(lead: Business) {
  return `https://${launchHostOf(lead)}`;
}

async function flagRelaunchNotes(lead: Business, notes: string[], siteUrl: string) {
  if (!notes.length) return;
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: `${lead.businessName}: check the relaunched site`,
    needs: "fix",
    ask: "Open the site and check what the launch noted.",
    fixer: "either",
    topic: "launch",
    urgent: false,
    options: [],
    details: notes.join("\n"),
    link: siteUrl,
  });
}

/** The client's own record and their domain's checks. A test has neither: it is no client, and it stays at our free address. */
async function saveForClient(lead: Business, siteUrl: string, records: ReportedLaunch["records"]) {
  if (isTest(lead)) return;
  await saveLaunchedSite({ slug: lead.slug, ownerEmail: lead.ownerEmail || lead.email, url: siteUrl, businessId: lead.id, createdBy: ACTOR });
  await prepareDomain(lead, records);
}

/** Marks the site live: the client's record, their portal, their domain's checks, and last the job. */
export async function finishLaunched(job: PreviewJob, lead: Business, launch: ReportedLaunch, fields: Partial<PreviewJob>) {
  const siteUrl = liveAddress(lead);
  const approvedPreview = approvedPreviewOf(job) || lead.previewUrl;
  const notes = launch.notes ?? [];
  await updateBusiness(lead.id, { vercelProjectId: launch.projectId, siteUrl, launchedAt: lead.launchedAt ?? new Date() });
  await closeFlagsOn(lead.id, ["launch"], "Closed itself: the site launched.", ACTOR);
  await flagRelaunchNotes(lead, notes, siteUrl);
  await saveForClient(lead, siteUrl, launch.records);
  await updateJob(job.id, { status: "done", step: "Live", result: { ...launch, approvedPreview }, ...fields });
  const records = launch.records.map((entry) => `${entry.type} ${entry.name} → ${entry.value}`).join(", ");
  await record(ACTOR, "launched the site", { businessId: lead.id, detail: [`${launch.liveUrl}; ${records}`, ...notes].join("; ") });
}

/** Keeps what the launch made until the owner approves. The client isn't told, and nothing about them changes. */
export async function finishPrepared(job: PreviewJob, lead: Business, launch: ReportedLaunch, fields: Partial<PreviewJob>) {
  await updateJob(job.id, { status: "done", step: "Ready to go live", result: { ...(job.result as object | null), ...launch }, ...fields });
  await record(ACTOR, "got the site ready to go live", { businessId: lead.id, detail: launch.liveUrl });
}

/** Whether the job was for the preview the owner sees now, at the address their site would launch on now. */
function isForThisVersion(job: PreviewJob, lead: Business): boolean {
  const { approvedPreview, host } = (job.result ?? {}) as Partial<PreparedLaunch>;
  return approvedPreview === lead.previewUrl && host === launchHostOf(lead);
}

async function preparesOf(businessId: string): Promise<PreviewJob[]> {
  return (await db())
    .select()
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.kind, "prepare")));
}

/** Whether the runner is getting an older version ready. The owner can approve theirs once it is done. */
export async function preparesOlderVersion(lead: Business): Promise<boolean> {
  const active = await activeJobFor(lead.id);
  return active?.kind === "prepare" && !isForThisVersion(active, lead);
}

/** Paid clients whose site has never been live and who have no job now, the longest waiting first. */
async function clientsBeforeLaunch(): Promise<Business[]> {
  const idle = sql`not exists (select 1 from ${previewJobs} where ${previewJobs.businessId} = ${businesses.id} and ${inArray(previewJobs.status, [...ACTIVE_JOB_STATUSES])})`;
  return (await db())
    .select()
    .from(businesses)
    .where(and(eq(businesses.stage, "paid"), isNotNull(businesses.paidAt), isNull(businesses.launchedAt), isNull(businesses.previewGoneAt), idle))
    .orderBy(asc(businesses.paidAt));
}

/** One try for each version: a version that failed waits for a rebuild, or for the full launch the owner's press starts. */
async function wantsPrepare(lead: Business): Promise<boolean> {
  if (launchBlocker(lead)) return false;
  return !(await preparesOf(lead.id)).some((job) => isForThisVersion(job, lead));
}

/** Queues the next paid client's site to be got ready, or null when every one is. */
export async function queueNextPrepare(): Promise<PreviewJob | null> {
  for (const lead of await clientsBeforeLaunch()) {
    if (!(await wantsPrepare(lead))) continue;
    const { job, created } = await requestPreview(lead, ACTOR, "", "prepare");
    if (created) return job;
  }
  return null;
}

const ANSWER_TIMEOUT_MS = 5_000;

/** Whether the deployed site opens now. It may have been made days before the owner approved it. */
async function opens(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) })).ok;
  } catch {
    return false;
  }
}

async function readyLaunch(lead: Business): Promise<PreviewJob | null> {
  const ready = (await preparesOf(lead.id)).find((job) => job.status === "done" && isForThisVersion(job, lead));
  return ready && (await opens((ready.result as PreparedLaunch).liveUrl)) ? ready : null;
}

/** Makes a finished prepare this lead's launch. Only one press gets it, and a job started meanwhile keeps it from both. */
async function takeReady(ready: PreviewJob, by: string, note: string): Promise<PreviewJob | null> {
  const now = new Date();
  const [job] = await (await db())
    .update(previewJobs)
    // No runner name: a lane that asks for work would take a running job under its name for one that was cut off.
    .set({ kind: "launch", status: "running", requestedBy: by, note, runnerName: "", createdAt: now, claimedAt: now, startedAt: now })
    .where(and(eq(previewJobs.id, ready.id), eq(previewJobs.kind, "prepare"), eq(previewJobs.status, "done")))
    .returning();
  return job ?? null;
}

/** Finishes a launch whose work is done. If that fails, the job is queued and the runner launches the site in full. */
async function launchReady(ready: PreviewJob, lead: Business, by: string, note: string): Promise<RequestResult | null> {
  const job = await takeReady(ready, by, note).catch(() => null);
  if (!job) return null;
  await record(by, "requested a launch", { businessId: lead.id, detail: note });
  const { approvedPreview, projectId, liveUrl, records, notes } = job.result as PreparedLaunch;
  try {
    await finishLaunched(job, lead, { projectId, liveUrl, records, notes }, { finishedAt: new Date() });
    return { job: { ...job, status: "done" }, created: true, noted: false };
  } catch (error) {
    console.error(`[launch] finishing ${lead.slug}'s prepared launch failed`, error);
    const queued = await updateJob(job.id, { status: "queued", step: "", claimedAt: null, startedAt: null, finishedAt: null, result: { approvedPreview } });
    return { job: queued, created: true, noted: false };
  }
}

/** The owner approved while the runner was still getting this version ready: what it is doing becomes their launch. */
async function launchWhenPrepared(lead: Business, by: string, note: string): Promise<RequestResult | null> {
  const active = await activeJobFor(lead.id);
  if (active?.kind !== "prepare" || !isForThisVersion(active, lead)) return null;
  const [job] = await (await db())
    .update(previewJobs)
    .set({ kind: "launch", requestedBy: by, note })
    .where(and(eq(previewJobs.id, active.id), eq(previewJobs.kind, "prepare"), inArray(previewJobs.status, [...ACTIVE_JOB_STATUSES]), notBeingReported))
    .returning();
  if (!job) return null;
  await record(by, "requested a launch", { businessId: lead.id, detail: note });
  return { job, created: true, noted: false };
}

/** Puts a client's site live: at once when it is ready, else as soon as the runner has done the work. */
export async function goLive(lead: Business, by: string, note = ""): Promise<RequestResult> {
  const waiting = await launchWhenPrepared(lead, by, note);
  if (waiting) return waiting;
  const ready = lead.launchedAt ? null : await readyLaunch(lead);
  const launched = ready && (await launchReady(ready, lead, by, note));
  return launched || requestPreview(lead, by, note, "launch");
}
