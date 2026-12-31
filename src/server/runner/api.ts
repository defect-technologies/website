import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Bot } from "@/lib/bots";
import { isTest, withoutTestLabel } from "@/lib/testBusiness";
import { READY_TO_SEND } from "@/lib/flags";
import { record } from "../activity";
import { type BuiltPreview, changesBuiltPreview, founderNote, isRepair, joinNotes, LOG_TAIL_LIMIT, MAX_FAILED_BUILDS, type JobKind, type RunnerSettings, RETRY_NOTE, RUNNER_ACTOR, RUNNER_ASK_AGAIN_SECONDS, SKIPPED_STEP } from "@/lib/previewJobs";
import { type BuildKind, designerSiteWaitsEmail, previewWaitsEmail, type PreviewWait } from "@/lib/turnEmails";
import { tellDesigner } from "../designers/tell";
import { DESIGNER_TURN_PATHS } from "../designers/work";
import { isReviewable } from "../review/queue";
import { isNeon } from "../db/client";
import type { BoardRedraw } from "@/lib/boards";
import type { RepairNotes } from "@/lib/repairs";
import type { BotKey, BrandFile, Business, PreviewJob } from "../db/schema";
import { env } from "../env";
import { launchHostOf } from "../integrations/domain";
import { siteSecret } from "../sites/siteKeys";
import { closeFlagsOn, raiseFlag } from "../bots/flags";
import { BotError } from "../bots/http";
import { ownedLead } from "../bots/leads";
import { asClause } from "@/lib/emailTemplate";
import { CriticNotesField } from "../review/criticNotes";
import { choiceForJob, choiceWaitsFor, countBoardsWaiting, redrawFor, type BoardChoice } from "../boards/store";
import { inspoForRunner } from "../boards/inspo";
import { brandFilesFor } from "../leads/brandFiles";
import { buildBrief } from "../leads/buildCommand";
import { ensurePriceArm, type PricedLead } from "../leads/priceArm";
import { welcomeLink } from "../outreach/compose";
import { updateBusiness } from "../leads/businesses";
import { OldSiteLossesField } from "../leads/oldSiteLosses";
import { cancelUnstartedBuild, turnedAway } from "../leads/turnedAway";
import { BuildName, nameFromPerson, withBuildName } from "./naming";
import { requireOurAddresses } from "./reportedAddresses";
import { maybePickForSpotCheck } from "../spotChecks";
import { approvedPreviewOf, askedByFounder, autoQueueNext, builtPreviewOf, buildsToday, claimJob, claimNextJob, failuresInARow, isActive, jobById, leadForJob, lockReport, orphanedJobs, queuedPreviewJobs, releaseReport, requestPreview, updateJob } from "./jobs";
import { clearFailureStreak, flagFailure, recordLeadFailure, recordMachineFault } from "./faults";
import { buildSavedNotes } from "./followUp";
import { refusedToBuild } from "./refuse";
import { repairChecks, repairNotesFor, RepairsField } from "./repairs";
import { finishLaunched, finishPrepared, queueNextPrepare } from "./goLive";
import { activePause, runnerSettings, updateRunnerSettings } from "./settings";
import { tellFounders } from "./tellFounders";

const ACTOR = RUNNER_ACTOR;
const PAUSE_WITHOUT_RESUME_MS = 60 * 60 * 1000;
const STOPPED_REASON = "Builds stopped after repeated failures. Press Resume in Settings > Automation.";

/**
 * Neon sleeps when nothing asks it and bills every minute awake, so on Neon the runner keeps to its two wake minutes
 * an hour. Any other database can be asked often, and the runner is told to.
 */
function askAgainHeader(): Record<string, string> {
  return isNeon(env.databaseUrl()) ? {} : { "X-Runner-Ask-Again": String(RUNNER_ASK_AGAIN_SECONDS) };
}

/** No work for the runner, with the reason in a header it can log and how soon to ask again. */
function idle(reason: string, stopped: boolean) {
  return new NextResponse(null, { status: 204, headers: { "X-Runner-Reason": reason, ...(stopped ? { "X-Runner-Stopped": "1" } : {}), ...askAgainHeader() } });
}

/** Why the runner may not build previews right now, or null if it may. */
type Inspo = Awaited<ReturnType<typeof inspoForRunner>>[number];

type Limits = { settings: RunnerSettings; noBuilds: string | null; paused: boolean };

/**
 * What the runner may start now. A stop after repeated failures, or Claude's usage pause, stops everything that uses Claude. The daily cap stops new sites
 * only: a job that stops at its design boards, or repairs a built site, doesn't count against it and goes ahead past it.
 */
async function limitsNow(): Promise<Limits> {
  const settings = await runnerSettings();
  if (settings.stopped) return { settings, noBuilds: STOPPED_REASON, paused: true };
  const pause = activePause(settings);
  if (pause) return { settings, noBuilds: `Paused until ${pause.toISOString()} after Claude's usage limit.`, paused: true };
  const today = await buildsToday();
  const capped = today >= settings.dailyCap ? `Daily cap reached: ${today} of ${settings.dailyCap} builds today (Pacific).` : null;
  return { settings, noBuilds: capped, paused: false };
}

/** A launch uses no Claude: it goes ahead through a pause or the daily cap, for a runner that says it can do one. */
const WITHOUT_CLAUDE: JobKind[] = ["launch", "prepare"];

/** One lane of the runner only launches (only=launch), so a client who has paid never waits for a build. */
const launchesOnly = (search: URLSearchParams) => search.get("only") === "launch";

/** The kinds of work this runner may take now. A runner from before a kind existed doesn't send its can=, so it's never handed one. */
function kindsAllowed(search: URLSearchParams, noBuilds: string | null): JobKind[] {
  const can = search.getAll("can");
  const withoutClaude = can.includes("launch") ? WITHOUT_CLAUDE : [];
  return noBuilds ? withoutClaude : [...withoutClaude, "preview"];
}

/** What the runner says about itself on each poll: its name, and the site-kit version it builds on now (kit=). */
type Asker = { runnerName: string; kit: string; search: URLSearchParams };

/**
 * A launch carries this one site's editor key, which the live site signs owner sessions with, so the runner
 * needn't store it. It stays in the runner's memory for that one launch.
 */
function launchPayload(job: PreviewJob, lead: Business) {
  if (job.kind === "preview") return {};
  const editorSecret = siteSecret(lead.slug);
  if (!editorSecret) throw new BotError(503, "There is no editor key for this site on the admin, so it can't be launched yet.");
  return { launch: { domain: launchHostOf(lead), editorSecret, previewUrl: approvedPreviewOf(job) || lead.previewUrl } };
}

/** Stages at which the owner has been sent their preview. */
const OWNER_HAS_SEEN: Business["stage"][] = ["sent", "clicked", "replied", "paid", "live"];

/**
 * brandFiles are the owner's artwork; the runner downloads them into the lead's folder before the builder starts.
 * inspo are photos a founder or designer gave as references for the look, each with what to take from it and who gave it.
 * `boards` tells the runner to stop a first build once it has made the lead's design boards, and `board` is the option
 * a founder chose from them, which this build is held to. `boardsAgain` tells it to draw three new options, with what
 * the founder said about the three they turned down. `repair` tells it to make the note's changes on the built
 * site as it is, and `repairNotes` are the founder's notes it pictures before and after. A founder's choice is always
 * built, so its job is never a repair.
 */
function jobPayload(job: PreviewJob, lead: PricedLead, checkoutUrl: string, files: { brand: BrandFile[]; inspo: Inspo[] }, boards: { on: boolean; choice: BoardChoice | null; redraw: BoardRedraw | null }, repair: { on: boolean; notes: RepairNotes | null }, asked: boolean) {
  const named = withoutTestLabel(lead);
  return {
    // To the runner, getting a site ready is a launch: only the admin knows that nobody has been told yet.
    job: { id: job.id, attempt: job.attempts, note: job.note, kind: job.kind === "prepare" ? "launch" : job.kind },
    ...(job.kind === "preview" && boards.on ? { boards: true } : {}),
    ...(boards.choice ? { board: boards.choice } : {}),
    ...(boards.redraw ? { boardsAgain: boards.redraw } : {}),
    // The check of their current site then only warns: a build a founder asked for is never skipped.
    ...(asked ? { asked: true } : {}),
    ...(repair.on ? { repair: true } : {}),
    ...(repair.on && repair.notes ? { repairNotes: repair.notes } : {}),
    lead: {
      id: lead.id,
      slug: lead.slug,
      businessName: named.businessName,
      confirmedName: nameFromPerson(named),
      website: lead.website,
      brief: buildBrief(named),
      priceArm: lead.priceArm,
      // The preview the owner has been shown, once one was sent: their notes are changes to it, not a new design.
      ownerPreviewUrl: OWNER_HAS_SEEN.includes(lead.stage) ? lead.previewUrl : "",
      checkoutUrl,
      brandFiles: files.brand.map(({ url, name }) => ({ url, name })),
      inspo: files.inspo,
    },
    ...launchPayload(job, lead),
  };
}

async function claimNewLead(runnerName: string, settings: RunnerSettings): Promise<PreviewJob | null> {
  if (!settings.autoQueue) return null;
  const queued = await autoQueueNext();
  return queued ? claimJob(runnerName, queued.id) : null;
}

/**
 * With design boards on, the runner draws designs for a new lead for founders to review. They stop at their boards and
 * build nothing, so they go ahead past the daily cap, until as many designs wait for a choice as Settings > Automation allows.
 */
async function claimDesignWork(runnerName: string, settings: RunnerSettings): Promise<PreviewJob | null> {
  if ((await countBoardsWaiting()) >= settings.mostDesignsWaiting) return null;
  return claimNewLead(runnerName, settings);
}

/** With design boards off, a new lead's first build is a whole build, held to the daily cap. */
async function claimBuildWork(runnerName: string, limits: Limits): Promise<PreviewJob | null> {
  if (limits.noBuilds) return null;
  return claimNewLead(runnerName, limits.settings);
}

/**
 * Why the runner has nothing to do, most telling first. With design boards on, the designs that wait for a choice
 * stop new ones before the daily cap does, and saying "Daily cap reached" then sent a founder looking in the wrong place.
 */
async function whyIdle(limits: Limits): Promise<string> {
  if (limits.paused) return limits.noBuilds ?? "Paused.";
  const waiting = limits.settings.designBoards ? await countBoardsWaiting() : 0;
  if (waiting >= limits.settings.mostDesignsWaiting) return `${waiting} designs wait for a founder's choice, as many as Settings > Automation allows, so no new ones are drawn.`;
  return limits.noBuilds ?? "Nothing queued, and no new lead with an email is waiting for a preview.";
}

/**
 * Past the daily cap, the oldest queued job that would repair a built site: someone's notes on a preview, made on the
 * site as it is. It is told apart the same way a claim tells it (repairing, below) from the lead as it is now.
 */
async function claimRepair({ runnerName, kit }: Asker): Promise<PreviewJob | null> {
  for (const job of await queuedPreviewJobs()) {
    if (!(await wouldRepair(job, await leadForJob(job), kit))) continue;
    const claimed = await claimJob(runnerName, job.id);
    if (claimed) return claimed;
  }
  return null;
}

/** Asked-for work the limits allow: any kind under the cap; past it, launches and then repairs. */
async function claimAsked(asker: Asker, limits: Limits): Promise<PreviewJob | null> {
  const kinds = kindsAllowed(asker.search, limits.noBuilds);
  const asked = kinds.length ? await claimNextJob(asker.runnerName, kinds, "asked") : null;
  if (asked || limits.paused || !limits.noBuilds) return asked;
  return claimRepair(asker);
}

/** With no launch waiting, a paid client's site is put on its own project before they press "make it live" (goLive.ts). */
async function claimPrepare({ runnerName, search }: Asker): Promise<PreviewJob | null> {
  if (!search.getAll("can").includes("launch")) return null;
  const queued = await queueNextPrepare();
  return queued ? claimJob(runnerName, queued.id) : null;
}

/** The next job: work a founder or client is waiting on first, then new designs a founder asked for, then the runner's own. */
async function claimWork(asker: Asker, limits: Limits): Promise<PreviewJob | null> {
  if (launchesOnly(asker.search)) return (await claimNextJob(asker.runnerName, WITHOUT_CLAUDE)) ?? claimPrepare(asker);
  const asked = (await claimAsked(asker, limits)) ?? (await claimPrepare(asker));
  if (asked || limits.paused) return asked;
  // New designs a founder asked for build nothing, so they go ahead past the daily cap, and before any the runner draws itself.
  const redraw = await claimNextJob(asker.runnerName, ["preview"], "redraw");
  if (redraw) return redraw;
  return limits.settings.designBoards ? claimDesignWork(asker.runnerName, limits.settings) : claimBuildWork(asker.runnerName, limits);
}

/** The next job whose business may be built for. Each one that may not is cancelled on the way, so the loop ends. */
async function claimAllowedWork(asker: Asker, limits: Limits): Promise<PreviewJob | null> {
  for (;;) {
    const job = await claimWork(asker, limits);
    if (!job || !(await refusedToBuild(job))) return job;
  }
}

/** A chosen design is always built and turned-down boards are always drawn again; otherwise isRepair decides. */
const repairing = (job: PreviewJob, built: BuiltPreview, kit: string, decided: { choice: unknown; redraw: unknown }) => !decided.choice && !decided.redraw && isRepair(job, built, kit);

/** Whether claiming this job now would make it a repair, without taking the lead's choice for it. */
async function wouldRepair(job: PreviewJob, lead: Business, kit: string): Promise<boolean> {
  const built = await builtPreviewOf(lead);
  if (!isRepair(job, built, kit)) return false;
  return repairing(job, built, kit, { choice: await choiceWaitsFor(lead.id, job.id), redraw: await redrawFor(lead.id) });
}

/**
 * How a claimed job treats the lead's design. A founder's or designer's choice is always built, and boards they turned
 * down are always drawn again. Otherwise a note about the preview the lead has keeps that preview's design: no boards,
 * and the note is repaired on the site as it is. The job keeps whether it was a repair, for the daily cap.
 */
async function designAndRepairFor(job: PreviewJob, lead: Business, kit: string) {
  const choice = job.kind === "preview" ? await choiceForJob(lead.id, job.id, job.note) : null;
  const redraw = job.kind === "preview" && !choice ? await redrawFor(lead.id) : null;
  const boards = { on: Boolean(redraw) || ((await runnerSettings()).designBoards && (Boolean(choice) || !changesBuiltPreview(job.note, lead.previewUrl))), choice, redraw };
  const repair = repairing(job, await builtPreviewOf(lead), kit, { choice, redraw });
  await updateJob(job.id, { repair });
  return { boards, repair: { on: repair, notes: repair ? await repairNotesFor(lead.id, lead.previewUrl) : null } };
}

const CLAIMED: Record<JobKind, string> = { preview: "claimed a preview build", launch: "claimed a launch", prepare: "started getting a site ready to go live" };

/** The kit version a runner sends, when it looks like one: a site's kit is compared with it to tell a repair from a full build. */
const kitOf = (search: URLSearchParams) => /^\d+\.\d+\.\d+$/.test(search.get("kit") ?? "") ? search.get("kit")! : "";

async function claimPayload(job: PreviewJob, { runnerName, kit }: Asker) {
  const lead = await ensurePriceArm(await leadForJob(job));
  await record(ACTOR, CLAIMED[job.kind as JobKind], { businessId: lead.id, detail: `${runnerName}, attempt ${job.attempts}` });
  const { boards, repair } = await designAndRepairFor(job, lead, kit);
  // A client who has paid already has their plan and a test never pays, so their previews carry no "Make it live" button.
  const files = { brand: await brandFilesFor(lead.id), inspo: await inspoForRunner(lead.id) };
  return jobPayload(job, lead, lead.paidAt || isTest(lead) ? "" : welcomeLink(lead), files, boards, repair, await askedByFounder(job));
}

/** GET /api/runner/next: claims one queued build, or 204 with why there's nothing to do. */
export async function claimNext(key: BotKey, request: Request) {
  const search = new URL(request.url).searchParams;
  const runnerName = search.get("runner")?.slice(0, 60) || key.name;
  const asker: Asker = { runnerName, kit: kitOf(search), search };
  for (const orphan of await orphanedJobs(runnerName)) await recordMachineFault(orphan, await leadForJob(orphan), "The runner was cut off and asked for new work.");
  const limits = await limitsNow();
  const job = await claimAllowedWork(asker, limits);
  if (!job) return idle(launchesOnly(search) ? "No site is waiting to go live." : await whyIdle(limits), Boolean(limits.settings.stopped));
  try {
    return await claimPayload(job, asker);
  } catch (error) {
    await recordMachineFault(job, await leadForJob(job), String(error));
    throw error;
  }
}

/** The job a runner holds now, which is the only one it may report on. */
async function claimedJob(id: string): Promise<PreviewJob> {
  const job = await jobById(id);
  if (!job) throw new BotError(404, "No preview job has that ID.");
  if (!isActive(job.status) || job.status === "queued") throw new BotError(409, `That job is ${job.status}, not claimed. Ask GET /next for work.`);
  return job;
}

/** One report of a job is applied at a time, so the same report sent twice has one effect. */
export async function withReportLock<Result>(id: string, apply: (job: PreviewJob) => Promise<Result>): Promise<Result> {
  await claimedJob(id);
  const job = await lockReport(id);
  if (!job) throw new BotError(503, "That report is still being saved. Send it again shortly.");
  try {
    return await apply(job);
  } finally {
    await releaseReport(id);
  }
}

export const ProgressBody = z.object({ started: z.boolean().default(false), step: z.string().trim().max(200).default("") });

/**
 * POST /api/runner/:job/progress. The runner waits for the first answer before it starts the builder, so a refusal there
 * stops the build of a business that opted out since the claim. A build already going ends in finishForTurnedAway.
 */
export async function reportProgress(id: string, body: z.infer<typeof ProgressBody>) {
  const job = await claimedJob(id);
  if (await cancelUnstartedBuild(job.id)) throw new BotError(409, "This business opted out, so its build was cancelled. Ask GET /next for work.");
  await updateJob(job.id, { status: "running", startedAt: job.startedAt ?? new Date(), step: body.step || job.step });
  return { ok: true };
}

export const DoneBody = z.object({
  status: z.enum(["done", "failed", "waiting_for_usage"]),
  business: BuildName,
  previewUrl: z.url({ protocol: /^https$/ }).optional(),
  verifyPassed: z.boolean().optional(),
  worstCls: z.number().min(0).optional(),
  criticVerdict: z.string().trim().max(200).optional(),
  /** Every note the critics wrote about this build; see lib/critics.ts. A runner without critics leaves it out. */
  criticNotes: CriticNotesField,
  /** The sentence about the prospect's present site that the cold email uses. A runner that reports it here leaves the deploy step's own report out. */
  problem: z.string().trim().max(400).optional(),
  tokens: z.number().int().min(0).optional(),
  minutes: z.number().min(0).optional(),
  apiEquivalentUsd: z.number().min(0).optional(),
  logTail: z.string().max(LOG_TAIL_LIMIT * 4).optional(),
  /** A repair's before and after pictures, by note id. Each was stored with PUT /api/runner/:job/repairs/:picture. */
  repairs: RepairsField,
  /** What their current website does that the new one doesn't. A runner from before this leaves it out. */
  oldSiteLosses: OldSiteLossesField.optional(),
  /** The site-kit version the built site is on. A repair can only be made on a site built on the runner's current kit. */
  kitVersion: z.string().trim().regex(/^\d+\.\d+\.\d+$/).optional(),
  /** With status "failed": the runner skipped this lead before building, because its current site is already good. */
  skipped: z.boolean().optional(),
  /** With status "failed": the build computer failed, not this business's build. A runner from before this leaves it out. */
  fault: z.literal("machine").optional(),
  resumeAt: z.iso.datetime({ offset: true }).optional(),
  launch: z
    .object({
      projectId: z.string().trim().min(1).max(100),
      liveUrl: z.url({ protocol: /^https$/ }),
      records: z.array(z.object({ host: z.string().max(253), type: z.enum(["A", "CNAME", "TXT"]), name: z.string().max(253), value: z.string().max(253) })).max(8),
      /** What a founder should look at on the relaunched site, such as an owner's text kept over the new design's. */
      notes: z.array(z.string().max(300)).max(20).optional(),
    })
    .optional(),
});
type Done = z.infer<typeof DoneBody>;

/** What the job cost so far. A field the runner left out is not written over. */
const spendOf = ({ tokens, minutes, apiEquivalentUsd }: Done) => ({ tokens, minutes, apiEquivalentUsd });

function results(body: Done) {
  return {
    finishedAt: new Date(),
    verifyPassed: body.verifyPassed ?? null,
    worstCls: body.worstCls ?? null,
    criticVerdict: body.criticVerdict ?? "",
    ...(body.criticNotes ? { criticNotes: body.criticNotes } : {}),
    tokens: body.tokens ?? null,
    minutes: body.minutes ?? null,
    apiEquivalentUsd: body.apiEquivalentUsd ?? null,
    logTail: (body.logTail ?? "").slice(-LOG_TAIL_LIMIT),
    ...(body.kitVersion ? { kitVersion: body.kitVersion } : {}),
  };
}

const emailProblemOf = (body: Done) => (body.problem ? { emailProblem: asClause(body.problem) } : {});

/** The design critic's last word was "revise": the preview goes up, but a founder looks before the owner does. */
const criticWantsRevision = (verdict: string | undefined) => /\brevise\b/i.test(verdict ?? "");

async function holdForReview(lead: Business, previewUrl: string, verdict: string) {
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: `Check ${lead.businessName}'s preview before it's sent`,
    needs: "decision",
    ask: "The design critic wants changes. Is it good enough to send to the owner?",
    options: [READY_TO_SEND, "Rebuild with a note"],
    fixer: "either",
    topic: "preview-review",
    urgent: false,
    details: `The design critic's verdict: "${verdict}". The preview is deployed and the lead stays out of the outreach queue until a founder decides.`,
    link: previewUrl,
  });
  await record(ACTOR, "held a preview for review", { businessId: lead.id, detail: verdict });
}

/**
 * An owner who has been sent a preview keeps seeing it until a founder looks at the new one: a rebuild for Talin
 * Market replaced the preview its owner had with an unreviewed redesign the moment it deployed.
 */
async function holdForOwner(lead: Business, previewUrl: string) {
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: `Check ${lead.businessName}'s new preview before the owner sees it`,
    needs: "decision",
    ask: "The owner still sees the preview they were sent. Should their link show this one instead?",
    options: ["Show it to the owner", "Rebuild with a note"],
    fixer: "either",
    topic: "preview-review",
    urgent: false,
    details: `The owner's link keeps showing ${lead.previewUrl} until a founder chooses.`,
    link: previewUrl,
  });
  await record(ACTOR, "held a new preview until a founder looks", { businessId: lead.id, detail: previewUrl });
}

/** A repair's checks as the job keeps them, or nothing when the runner sent no pictures. */
async function repairsOf(lead: Business, body: Done): Promise<ReturnType<typeof repairChecks>> {
  return body.repairs?.length ? repairChecks(lead.id, await repairNotesFor(lead.id, lead.previewUrl), body.repairs) : [];
}

/** What a finished preview keeps in preview_jobs.result, or nothing when there is neither. */
async function builtResult(lead: Business, body: Done): Promise<{ result?: Record<string, unknown> }> {
  const repairs = await repairsOf(lead, body);
  const result = { ...(repairs.length ? { repairs } : {}), ...(body.oldSiteLosses ? { losses: body.oldSiteLosses } : {}) };
  return Object.keys(result).length ? { result } : {};
}

const buildKindOf = (note: string): BuildKind => (founderNote(note) ? "rebuilt" : "built");

/** The email that a built preview waits. One the owner must not see yet is answered on Today, where its flag is. */
async function tellFoundersPreviewWaits(job: PreviewJob, lead: Business, wait: PreviewWait) {
  const onToday = wait === "owner";
  const email = (adminUrl: string) => previewWaitsEmail({ business: lead.businessName, build: buildKindOf(job.note), wait, link: onToday ? adminUrl : `${adminUrl}/review?id=${lead.id}`, list: onToday ? null : adminUrl });
  await tellFounders(email, onToday ? {} : { onYourTurn: lead.id });
}

/** A site the business has not been sent yet is its designer's to check, when one took it. */
async function tellDesignerPreviewWaits(lead: Business) {
  if (!isReviewable(lead.stage)) return;
  await tellDesigner(lead.id, (siteUrl) => designerSiteWaitsEmail(lead.businessName, `${siteUrl}${DESIGNER_TURN_PATHS.review(lead.id)}`));
}

/**
 * The owner was sent a preview that still works, so they keep seeing it until a founder looks at this one. An owner
 * whose preview is gone has nothing to keep seeing, so the new one becomes their link at once.
 */
const ownerKeepsTheirs = (lead: Business, previewUrl: string) => OWNER_HAS_SEEN.includes(lead.stage) && Boolean(lead.previewUrl) && !lead.previewGoneAt && lead.previewUrl !== previewUrl;

async function markDeployed(job: PreviewJob, previewUrl: string, body: Done, kept: { result?: Record<string, unknown> }) {
  await updateJob(job.id, { status: "done", previewUrl, step: "Deployed", ...results(body), ...kept });
}

/**
 * A build that ended after the business opted out: the link is stored so the daily cleanup can delete it, and nothing
 * else happens. No stage moves and nobody is emailed or asked anything.
 */
async function finishForTurnedAway(job: PreviewJob, lead: Business, previewUrl: string, body: Done) {
  const kept = await builtResult(lead, body);
  await updateBusiness(lead.id, { previewUrl, previewBuiltAt: new Date(), previewGoneAt: null });
  await markDeployed(job, previewUrl, body, kept);
  await record(ACTOR, "built a preview for a business that opted out", { businessId: lead.id, detail: previewUrl });
}

/** The job is marked done last: a failure before that leaves it running, so the runner can report again and finish the lead. */
async function finishBuilt(job: PreviewJob, lead: Business, body: Done) {
  if (!body.previewUrl) throw new BotError(400, "A finished build needs previewUrl, the deployed preview's https address.");
  await clearFailureStreak();
  if (turnedAway(lead)) return finishForTurnedAway(job, lead, body.previewUrl, body);
  // Read before the lead's preview changes below: the notes are the ones written about the preview it has now.
  const kept = await builtResult(lead, body);
  const ownerHasOne = ownerKeepsTheirs(lead, body.previewUrl);
  const held = lead.stage === "new" && criticWantsRevision(body.criticVerdict);
  const ready = lead.stage === "new" && !held ? { stage: "preview_built" as const } : {};
  const newLink = ownerHasOne ? {} : { previewUrl: body.previewUrl, previewGoneAt: null, previewCheckedAt: null };
  await updateBusiness(lead.id, { ...newLink, previewBuiltAt: new Date(), ...emailProblemOf(body), ...ready });
  await closeFlagsOn(lead.id, ["build", "preview-review"], "Closed itself: a new preview was built.", ACTOR);
  // A held preview already waits for a founder, so only the others are sampled for a spot check.
  if (ownerHasOne) await holdForOwner(lead, body.previewUrl);
  else if (held) await holdForReview(lead, body.previewUrl, body.criticVerdict ?? "");
  else await maybePickForSpotCheck(lead, body.previewUrl, job.id, ACTOR);
  await markDeployed(job, body.previewUrl, body, kept);
  const cost = body.apiEquivalentUsd === undefined ? "" : `, about $${body.apiEquivalentUsd.toFixed(2)} at API prices`;
  // A launched site's rebuilt design waits for the owner's OK; the Client care bot publishes it by launching again.
  await record(ACTOR, lead.vercelProjectId ? "built changes for the owner to review" : "built a preview", { businessId: lead.id, detail: `${body.previewUrl}${cost}` });
  await tellFoundersPreviewWaits(job, lead, ownerHasOne ? "owner" : held ? "held" : null);
  await tellDesignerPreviewWaits(lead);
}

/** The result a launch must report, whichever kind of job ran it. */
function reportedLaunch(body: Done) {
  if (!body.launch) throw new BotError(400, "A finished launch needs launch: { projectId, liveUrl, records }.");
  return body.launch;
}

const finishLaunch = (job: PreviewJob, lead: Business, body: Done) => finishLaunched(job, lead, reportedLaunch(body), results(body));

const finishPrepare = (job: PreviewJob, lead: Business, body: Done) => finishPrepared(job, lead, reportedLaunch(body), results(body));

const FINISH_DONE: Record<JobKind, (job: PreviewJob, lead: Business, body: Done) => Promise<void>> = {
  preview: finishBuilt,
  launch: finishLaunch,
  prepare: finishPrepare,
};

function finishDone(job: PreviewJob, lead: Business, body: Done) {
  return FINISH_DONE[job.kind as JobKind](job, lead, body);
}

function lastLines(text: string, count: number) {
  return text.trim().split("\n").slice(-count).join("\n");
}

/** A paying client, a founder who wrote a note, or an owner who is in the middle of looking. */
const someoneWaits = (job: PreviewJob, lead: Business) => Boolean(lead.paidAt) || Boolean(founderNote(job.note)) || ["sent", "clicked", "replied"].includes(lead.stage);

/** A failed build tries once more by itself with a note pointing at what failed. After that it reaches a founder only when someone waits for it. */
async function retryOrGiveUp(job: PreviewJob, lead: Business, body: Done) {
  if (turnedAway(lead)) return;
  if (job.kind === "preview" && (await failuresInARow(lead.id)) < MAX_FAILED_BUILDS) {
    await requestPreview(lead, ACTOR, joinNotes(job.note, RETRY_NOTE));
    return;
  }
  if (someoneWaits(job, lead)) await flagFailure(job, lead, body.logTail ?? "");
  else await record(ACTOR, "gave up on a preview", { businessId: lead.id, detail: `${MAX_FAILED_BUILDS} builds in a row failed, so this lead is skipped.` });
}

/** Skipped before building: recorded with its reason, never retried and never flagged. */
async function finishSkipped(job: PreviewJob, lead: Business, body: Done) {
  await updateJob(job.id, { status: "failed", step: SKIPPED_STEP, ...results(body) });
  await record(ACTOR, "skipped a lead", { businessId: lead.id, detail: body.criticVerdict || "Their current site is already good." });
}

const FAILED: Record<JobKind, string> = { preview: "preview build failed", launch: "launch failed", prepare: "couldn't get a site ready to go live" };

async function finishFailed(job: PreviewJob, lead: Business, body: Done) {
  if (body.skipped && job.kind === "preview") {
    await clearFailureStreak();
    return finishSkipped(job, lead, body);
  }
  if (body.fault && job.kind === "preview") return recordMachineFault(job, lead, body.logTail ?? "", spendOf(body));
  await updateJob(job.id, { status: "failed", step: "Failed", ...results(body) });
  await record(ACTOR, FAILED[job.kind as JobKind], { businessId: lead.id, detail: lastLines(body.logTail ?? "", 3) });
  if (job.kind === "preview") await recordLeadFailure(lead.id, body.logTail ?? "");
  await retryOrGiveUp(job, lead, body);
}

async function finishWaiting(job: PreviewJob, lead: Business, body: Done) {
  const resume = body.resumeAt ? new Date(body.resumeAt) : new Date(Date.now() + PAUSE_WITHOUT_RESUME_MS);
  await updateJob(job.id, { status: "queued", step: "", claimedAt: null, startedAt: null, logTail: (body.logTail ?? "").slice(-LOG_TAIL_LIMIT), ...spendOf(body) });
  await updateRunnerSettings({ pausedUntil: resume.toISOString() }, ACTOR);
  await record(ACTOR, "paused for Claude usage", { businessId: lead.id, detail: `Back in the queue; builds resume ${resume.toISOString()}` });
}

const FINISHERS: Record<Done["status"], (job: PreviewJob, lead: Business, body: Done) => Promise<void>> = {
  done: finishDone,
  failed: finishFailed,
  waiting_for_usage: finishWaiting,
};

/** POST /api/runner/:job/done */
export async function reportDone(id: string, body: Done) {
  return withReportLock(id, async (job) => {
    const lead = await leadForJob(job);
    if (body.status === "done") await requireOurAddresses(job.kind as JobKind, lead, body);
    await FINISHERS[body.status](job, await withBuildName(lead, body.business), body);
    await buildSavedNotes(job.id);
    return { ok: true, status: body.status === "waiting_for_usage" ? "queued" : body.status };
  });
}

export const RequestBody = z.preprocess((value) => value ?? {}, z.object({ note: z.string().trim().max(2000).default("") }));

/** POST /api/bot/leads/:id/request-preview, for the Outreach bot once a founder switches it on. */
export async function botRequestPreview(key: BotKey, id: string, body: z.infer<typeof RequestBody>) {
  if (key.bot !== "outreach") throw new BotError(403, "Only the Outreach bot requests previews.");
  if (!(await runnerSettings()).outreachPicksPreviews) throw new BotError(403, "Requesting previews isn't switched on for you yet. Leave it to the founders.");
  const lead = await ownedLead(key, id);
  const { job, created } = await requestPreview(lead, `bot:${key.bot}`, body.note);
  return { ok: true, jobId: job.id, status: job.status, alreadyQueued: !created };
}
