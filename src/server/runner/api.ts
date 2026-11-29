import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Bot } from "@/lib/bots";
import { record } from "../activity";
import { changesBuiltPreview, founderNote, isKitUpdate, isRepair, MAX_FAILED_BUILDS, NEW_DESIGN_NOTE, type JobKind, type RunnerSettings, RETRY_NOTE, RUNNER_ACTOR, RUNNER_ASK_AGAIN_SECONDS, SKIPPED_STEP } from "@/lib/previewJobs";
import { POINTING_NOTE } from "@/lib/review";
import { type BuildKind, previewWaitsEmail, type PreviewWait } from "@/lib/turnEmails";
import { isNeon } from "../db/client";
import type { BoardRedraw } from "@/lib/boards";
import type { RepairNotes } from "@/lib/repairs";
import type { BotKey, BrandFile, Business, PreviewJob } from "../db/schema";
import { env } from "../env";
import { launchDomainOf } from "../integrations/domain";
import { saveLaunchedSite } from "../sites/clientSites";
import { closeFlagsOn, raiseFlag } from "../bots/flags";
import { BotError } from "../bots/http";
import { ownedLead } from "../bots/leads";
import { asClause } from "@/lib/emailTemplate";
import { CriticNotesField } from "../review/criticNotes";
import { choiceForJob, choiceWaitsFor, countBoardsWaiting, newestBoardFor, noteBehindBoards, redrawFor, type BoardChoice } from "../boards/store";
import { inspoForRunner } from "../boards/inspo";
import { brandFilesFor } from "../leads/brandFiles";
import { buildBrief } from "../leads/buildCommand";
import { ensurePriceArm, type PricedLead } from "../leads/priceArm";
import { welcomeLink } from "../outreach/compose";
import { updateBusiness } from "../leads/businesses";
import { BuildName, withBuildName } from "./naming";
import { maybePickForSpotCheck } from "../spotChecks";
import { AUTO_QUEUE_ACTOR, autoQueueNext, buildsToday, claimJob, claimNextJob, failuresInARow, isActive, jobById, leadForJob, queuedPreviewJobs, requeueOrphans, requestPreview, updateJob } from "./jobs";
import { diagnose, failureLines } from "./diagnose";
import { repairChecks, repairNotesFor, RepairsField } from "./repairs";
import { activePause, runnerSettings, updateRunnerSettings } from "./settings";
import { tellFounders } from "./tellFounders";
import { oldPreviewsToPutBack, previewIsUp } from "../leads/previewExpiry";
import { carryReviews } from "../review/carryReviews";

const ACTOR = RUNNER_ACTOR;
const PAUSE_WITHOUT_RESUME_MS = 60 * 60 * 1000;
const LOG_TAIL_LIMIT = 8000;

/**
 * Neon sleeps when nothing asks it and bills every minute awake, so on Neon the runner keeps to its two wake minutes
 * an hour. Any other database can be asked often, and the runner is told to.
 */
function askAgainHeader(): Record<string, string> {
  return isNeon(env.databaseUrl()) ? {} : { "X-Runner-Ask-Again": String(RUNNER_ASK_AGAIN_SECONDS) };
}

/** No work for the runner, with the reason in a header it can log and how soon to ask again. */
function idle(reason: string) {
  return new NextResponse(null, { status: 204, headers: { "X-Runner-Reason": reason, ...askAgainHeader() } });
}

/** Why the runner may not build previews right now, or null if it may. */
type Inspo = Awaited<ReturnType<typeof inspoForRunner>>[number];

type Limits = { settings: RunnerSettings; noBuilds: string | null; paused: boolean };

/**
 * What the runner may start now. Claude's usage pause stops everything that uses Claude. The daily cap stops new sites
 * only: a job that stops at its design boards, or repairs a built site, doesn't count against it and goes ahead past it.
 */
async function limitsNow(): Promise<Limits> {
  const settings = await runnerSettings();
  const pause = activePause(settings);
  if (pause) return { settings, noBuilds: `Paused until ${pause.toISOString()} after Claude's usage limit.`, paused: true };
  const today = await buildsToday();
  const capped = today >= settings.dailyCap ? `Daily cap reached: ${today} of ${settings.dailyCap} builds today (Pacific).` : null;
  return { settings, noBuilds: capped, paused: false };
}

/** Kinds that use no Claude: they go ahead through a pause or the daily cap, for a runner that says it can do them. */
const WITHOUT_CLAUDE: JobKind[] = ["launch", "redeploy"];

/**
 * The kinds of work this runner may take now. A launch and a redeploy use no Claude, so they go ahead through a pause
 * or the daily cap. A runner from before a kind existed doesn't send its can=, so it's never handed one.
 */
function kindsAllowed(search: URLSearchParams, noBuilds: string | null): JobKind[] {
  const can = search.getAll("can");
  const withoutClaude = WITHOUT_CLAUDE.filter((kind) => can.includes(kind));
  return noBuilds ? withoutClaude : [...withoutClaude, "preview"];
}

/**
 * Deploys again an old preview the cleanup deleted, or is about to: the site the runner already built, unchanged.
 * A paying client's preview is kept by the cleanup, so it's put back only when it's actually gone.
 */
async function claimPutBack(runnerName: string, search: URLSearchParams): Promise<PreviewJob | null> {
  if (!search.getAll("can").includes("redeploy")) return null;
  for (const lead of await oldPreviewsToPutBack()) {
    if (lead.paidAt && (await previewIsUp(lead.previewUrl))) continue;
    const { job, created } = await requestPreview(lead, AUTO_QUEUE_ACTOR, "", "redeploy");
    const claimed = created ? await claimJob(runnerName, job.id) : null;
    if (claimed) return claimed;
  }
  return null;
}

/**
 * A launch carries the editor secret the live site signs owner sessions with, so the runner
 * needn't store it. It stays in the runner's memory for that one launch.
 */
function launchPayload(job: PreviewJob, lead: Business) {
  if (job.kind !== "launch") return {};
  const editorSecret = env.editorSecret();
  if (!editorSecret) throw new BotError(503, "EDITOR_SECRET isn't set on the admin, so a site can't be launched yet.");
  return { launch: { domain: launchDomainOf(lead) ?? "", editorSecret } };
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
function jobPayload(job: PreviewJob, lead: PricedLead, checkoutUrl: string, files: { brand: BrandFile[]; inspo: Inspo[] }, boards: { on: boolean; choice: BoardChoice | null; redraw: BoardRedraw | null }, repair: { on: boolean; notes: RepairNotes | null }) {
  return {
    job: { id: job.id, attempt: job.attempts, note: job.note, kind: job.kind },
    ...(job.kind === "preview" && boards.on ? { boards: true } : {}),
    ...(boards.choice ? { board: boards.choice } : {}),
    ...(boards.redraw ? { boardsAgain: boards.redraw } : {}),
    ...(repair.on ? { repair: true } : {}),
    ...(repair.on && repair.notes ? { repairNotes: repair.notes } : {}),
    lead: {
      id: lead.id,
      slug: lead.slug,
      businessName: lead.businessName,
      website: lead.website,
      brief: buildBrief(lead),
      priceArm: lead.priceArm,
      // The preview the owner has been shown, once one was sent: their notes are changes to it, not a new design.
      ownerPreviewUrl: OWNER_HAS_SEEN.includes(lead.stage) ? lead.previewUrl : "",
      checkoutUrl,
      brandFiles: files.brand.map(({ url, name }) => ({ url, name })),
      inspo: files.inspo,
    },
    ...launchPayload(job, lead),
    // The preview the redeploy puts back: the runner deploys the site only if it still holds that design.
    ...(job.kind === "redeploy" ? { redeploy: { previewUrl: lead.previewUrl } } : {}),
  };
}

async function claimNewLead(runnerName: string, settings: RunnerSettings): Promise<PreviewJob | null> {
  if (!settings.autoQueue) return null;
  const queued = await autoQueueNext();
  return queued ? claimJob(runnerName, queued.id) : null;
}

/**
 * With design boards on, the runner draws designs for founders to review: first for an unreviewed preview whose
 * kit-only update was queued (it gets three new designs, not the old design on a newer kit), then for a new lead.
 * Both stop at their boards and build nothing, so they go ahead past the daily cap, until as many designs wait for a
 * choice as Settings > Automation allows.
 */
async function claimDesignWork(runnerName: string, settings: RunnerSettings): Promise<PreviewJob | null> {
  if ((await countBoardsWaiting()) >= settings.mostDesignsWaiting) return null;
  const update = await claimNextJob(runnerName, ["preview"], "backfill");
  if (!update) return claimNewLead(runnerName, settings);
  await record(ACTOR, "drew new designs in place of a kit-only update", { businessId: update.businessId });
  return updateJob(update.id, { note: NEW_DESIGN_NOTE });
}

/** With design boards off, a new lead's first build and a kit-only update are whole builds, held to the daily cap. */
async function claimBuildWork(runnerName: string, kinds: JobKind[], limits: Limits): Promise<PreviewJob | null> {
  if (limits.noBuilds) return null;
  return (await claimNewLead(runnerName, limits.settings)) ?? claimNextJob(runnerName, kinds, "backfill");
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
async function claimRepair(runnerName: string): Promise<PreviewJob | null> {
  for (const job of await queuedPreviewJobs()) {
    if (!(await wouldRepair(job, await leadForJob(job)))) continue;
    const claimed = await claimJob(runnerName, job.id);
    if (claimed) return claimed;
  }
  return null;
}

/** Asked-for work the limits allow: any kind under the cap; past it, launches and then repairs. */
async function claimAsked(runnerName: string, search: URLSearchParams, limits: Limits): Promise<PreviewJob | null> {
  const kinds = kindsAllowed(search, limits.noBuilds);
  const asked = kinds.length ? await claimNextJob(runnerName, kinds, "asked") : null;
  if (asked || limits.paused || !limits.noBuilds) return asked;
  return claimRepair(runnerName);
}

/** The next job: work a founder or client is waiting on first, then designs to review, or builds with boards off. */
async function claimWork(runnerName: string, search: URLSearchParams, limits: Limits): Promise<PreviewJob | null> {
  const asked = await claimAsked(runnerName, search, limits);
  if (asked) return founderJob(asked);
  // Putting an old preview back up uses no Claude, so it goes ahead through a pause, before any new design or build.
  const putBack = await claimPutBack(runnerName, search);
  if (putBack || limits.paused) return putBack;
  // New designs a founder asked for build nothing, so they go ahead past the daily cap, and before any the runner draws itself.
  const redraw = await claimNextJob(runnerName, ["preview"], "redraw");
  if (redraw) return founderJob(redraw);
  return limits.settings.designBoards ? claimDesignWork(runnerName, limits.settings) : claimBuildWork(runnerName, kindsAllowed(search, limits.noBuilds), limits);
}

/**
 * A job queued as a kit-only update that a founder's decision made theirs (one queued before a decision took over
 * its job) carries the note of the job that made the boards, as the decision itself would have queued it.
 */
async function founderJob(job: PreviewJob): Promise<PreviewJob> {
  if (!isKitUpdate(job.note)) return job;
  const board = await newestBoardFor(job.businessId);
  return board ? updateJob(job.id, { note: await noteBehindBoards(board) }) : job;
}

/** A chosen design is always built and turned-down boards are always drawn again; otherwise isRepair decides. */
const repairing = (job: PreviewJob, lead: Business, decided: { choice: unknown; redraw: unknown }) => !decided.choice && !decided.redraw && isRepair(job, lead.previewUrl);

/** Whether claiming this job now would make it a repair, without taking the lead's choice for it. */
async function wouldRepair(job: PreviewJob, lead: Business): Promise<boolean> {
  if (!isRepair(job, lead.previewUrl)) return false;
  return repairing(job, lead, { choice: await choiceWaitsFor(lead.id, job.id), redraw: await redrawFor(lead.id) });
}

/**
 * How a claimed job treats the lead's design. A founder's or designer's choice is always built, and boards they turned
 * down are always drawn again. Otherwise a note about the preview the lead has keeps that preview's design: no boards,
 * and the note is repaired on the site as it is. The job keeps whether it was a repair, for the daily cap.
 */
async function designAndRepairFor(job: PreviewJob, lead: Business) {
  if (job.kind === "redeploy") return { boards: { on: false, choice: null, redraw: null }, repair: { on: false, notes: null } };
  const choice = job.kind === "preview" ? await choiceForJob(lead.id, job.id) : null;
  const redraw = job.kind === "preview" && !choice ? await redrawFor(lead.id) : null;
  const boards = { on: Boolean(redraw) || ((await runnerSettings()).designBoards && (Boolean(choice) || !changesBuiltPreview(job.note, lead.previewUrl))), choice, redraw };
  const repair = repairing(job, lead, { choice, redraw });
  await updateJob(job.id, { repair });
  return { boards, repair: { on: repair, notes: repair ? await repairNotesFor(lead.id, lead.previewUrl) : null } };
}

const CLAIMED: Record<JobKind, string> = { preview: "claimed a preview build", launch: "claimed a launch", redeploy: "claimed an expired preview to put back up" };

/** GET /api/runner/next: claims one queued build, or 204 with why there's nothing to do. */
export async function claimNext(key: BotKey, request: Request) {
  const search = new URL(request.url).searchParams;
  const runnerName = search.get("runner")?.slice(0, 60) || key.name;
  for (const orphan of await requeueOrphans(runnerName)) {
    await record(ACTOR, "put a cut-off build back in the queue", { businessId: orphan.businessId, detail: `${runnerName} asked for new work while it was still marked as building this one` });
  }
  const limits = await limitsNow();
  const job = await claimWork(runnerName, search, limits);
  if (!job) return idle(await whyIdle(limits));
  const lead = await ensurePriceArm(await leadForJob(job));
  await record(ACTOR, CLAIMED[job.kind as JobKind], { businessId: lead.id, detail: `${runnerName}, attempt ${job.attempts}` });
  const { boards, repair } = await designAndRepairFor(job, lead);
  // A client who has paid already has their plan, so their previews carry no "Make it live" button.
  const files = { brand: await brandFilesFor(lead.id), inspo: await inspoForRunner(lead.id) };
  return jobPayload(job, lead, lead.paidAt ? "" : welcomeLink(lead), files, boards, repair);
}

async function claimedJob(id: string): Promise<PreviewJob> {
  const job = await jobById(id);
  if (!job) throw new BotError(404, "No preview job has that ID.");
  if (!isActive(job.status) || job.status === "queued") throw new BotError(409, `That job is ${job.status}, not claimed. Ask GET /next for work.`);
  return job;
}

export const ProgressBody = z.object({ started: z.boolean().default(false), step: z.string().trim().max(200).default("") });

/** POST /api/runner/:job/progress */
export async function reportProgress(id: string, body: z.infer<typeof ProgressBody>) {
  const job = await claimedJob(id);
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
  /** A redeploy: the runner's site folder still holds the design the old preview showed (its deploy log says so). */
  sameDesign: z.boolean().optional(),
  /** A failed redeploy: the runner has no site folder for this lead, or it holds a different design now. */
  siteGone: z.boolean().optional(),
  /** With status "failed": the runner skipped this lead before building, because its current site is already good. */
  skipped: z.boolean().optional(),
  resumeAt: z.iso.datetime({ offset: true }).optional(),
  launch: z
    .object({
      projectId: z.string().trim().min(1).max(100),
      liveUrl: z.url({ protocol: /^https$/ }),
      records: z.array(z.object({ host: z.string().max(253), type: z.enum(["A", "CNAME", "TXT"]), name: z.string().max(253), value: z.string().max(253) })).max(8),
    })
    .optional(),
});
type Done = z.infer<typeof DoneBody>;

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
    options: ["Ready to send", "Rebuild with a note"],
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

/** A repair's checks as the job keeps them (preview_jobs.result), or nothing when the runner sent no pictures. */
async function repairResult(lead: Business, body: Done): Promise<{ result?: { repairs: ReturnType<typeof repairChecks> } }> {
  if (!body.repairs?.length) return {};
  const repairs = repairChecks(lead.id, await repairNotesFor(lead.id, lead.previewUrl), body.repairs);
  return repairs.length ? { result: { repairs } } : {};
}

function buildKindOf(note: string): BuildKind {
  const written = founderNote(note);
  if (!written) return "built";
  return written === POINTING_NOTE ? "updated" : "rebuilt";
}

/** The email that a built preview waits. One the owner must not see yet is answered on Today, where its flag is. */
async function tellFoundersPreviewWaits(job: PreviewJob, lead: Business, wait: PreviewWait) {
  const onToday = wait === "owner";
  const email = (adminUrl: string) => previewWaitsEmail({ business: lead.businessName, build: buildKindOf(job.note), wait, link: onToday ? adminUrl : `${adminUrl}/review?id=${lead.id}`, list: onToday ? null : adminUrl });
  await tellFounders(email, onToday ? {} : { onYourTurn: lead.id });
}

/** The job is marked done last: a failure before that leaves it running, so the runner can report again and finish the lead. */
async function finishBuilt(job: PreviewJob, lead: Business, body: Done) {
  if (!body.previewUrl) throw new BotError(400, "A finished build needs previewUrl, the deployed preview's https address.");
  // Read before the lead's preview changes below: the notes are the ones written about the preview it has now.
  const repaired = await repairResult(lead, body);
  const ownerHasOne = OWNER_HAS_SEEN.includes(lead.stage) && Boolean(lead.previewUrl) && lead.previewUrl !== body.previewUrl;
  const held = lead.stage === "new" && criticWantsRevision(body.criticVerdict);
  const ready = lead.stage === "new" && !held ? { stage: "preview_built" as const } : {};
  await updateBusiness(lead.id, { ...(ownerHasOne ? {} : { previewUrl: body.previewUrl }), previewBuiltAt: new Date(), ...emailProblemOf(body), ...ready });
  await closeFlagsOn(lead.id, ["build", "preview-review"], "Closed itself: a new preview was built.", ACTOR);
  // A held preview already waits for a founder, so only the others are sampled for a spot check.
  if (ownerHasOne) await holdForOwner(lead, body.previewUrl);
  else if (held) await holdForReview(lead, body.previewUrl, body.criticVerdict ?? "");
  else await maybePickForSpotCheck(lead, body.previewUrl, job.id, ACTOR);
  await updateJob(job.id, { status: "done", previewUrl: body.previewUrl, step: "Deployed", ...results(body), ...repaired });
  const cost = body.apiEquivalentUsd === undefined ? "" : `, about $${body.apiEquivalentUsd.toFixed(2)} at API prices`;
  // A launched site's rebuilt design waits for the owner's OK; the Client care bot publishes it by launching again.
  await record(ACTOR, lead.vercelProjectId ? "built changes for the owner to review" : "built a preview", { businessId: lead.id, detail: `${body.previewUrl}${cost}` });
  await tellFoundersPreviewWaits(job, lead, ownerHasOne ? "owner" : held ? "held" : null);
}

/** The address the site answers on once the owner connects their domain, or the Vercel one until then. */
function liveAddress(lead: Business, liveUrl: string) {
  const domain = launchDomainOf(lead);
  return domain ? `https://${domain}` : liveUrl;
}

async function finishLaunched(job: PreviewJob, lead: Business, body: Done) {
  if (!body.launch) throw new BotError(400, "A finished launch needs launch: { projectId, liveUrl, records }.");
  const siteUrl = liveAddress(lead, body.launch.liveUrl);
  await updateBusiness(lead.id, { vercelProjectId: body.launch.projectId, siteUrl, launchedAt: lead.launchedAt ?? new Date() });
  await closeFlagsOn(lead.id, ["launch"], "Closed itself: the site launched.", ACTOR);
  await saveLaunchedSite({ slug: lead.slug, ownerEmail: lead.ownerEmail || lead.email, url: siteUrl, businessId: lead.id, createdBy: ACTOR });
  await updateJob(job.id, { status: "done", step: "Live", result: body.launch, ...results(body) });
  const records = body.launch.records.map((entry) => `${entry.type} ${entry.name} → ${entry.value}`).join(", ");
  await record(ACTOR, "launched the site", { businessId: lead.id, detail: `${body.launch.liveUrl}; ${records}` });
}

/**
 * An old preview is up again at a new address. Every link we send goes through /p/<code>, so emails already sent open
 * the new one. Founders' reviews come along only when the runner confirmed it deployed the same design.
 */
async function finishRedeployed(job: PreviewJob, lead: Business, body: Done) {
  if (!body.previewUrl) throw new BotError(400, "A finished redeploy needs previewUrl, the deployed preview's https address.");
  if (body.sameDesign) await carryReviews(lead.id, lead.previewUrl, body.previewUrl);
  await updateBusiness(lead.id, { previewUrl: body.previewUrl });
  await updateJob(job.id, { status: "done", previewUrl: body.previewUrl, step: "Deployed again", ...results(body) });
  await record(ACTOR, "put an expired preview back up", { businessId: lead.id, detail: `${lead.previewUrl} is now ${body.previewUrl}` });
}

const FINISH_DONE: Record<JobKind, (job: PreviewJob, lead: Business, body: Done) => Promise<void>> = {
  preview: finishBuilt,
  launch: finishLaunched,
  redeploy: finishRedeployed,
};

function finishDone(job: PreviewJob, lead: Business, body: Done) {
  return FINISH_DONE[job.kind as JobKind](job, lead, body);
}

function lastLines(text: string, count: number) {
  return text.trim().split("\n").slice(-count).join("\n");
}

/** A failed build tries once more by itself with a note pointing at what failed. After that, only a paying client's failure reaches a founder. */
async function retryOrGiveUp(job: PreviewJob, lead: Business, body: Done) {
  if (job.kind === "preview" && (await failuresInARow(lead.id)) < MAX_FAILED_BUILDS) {
    await requestPreview(lead, ACTOR, [job.note, RETRY_NOTE].filter(Boolean).join("\n\n"));
    return;
  }
  if (lead.paidAt) await flagFailure(job, lead, body);
  else await record(ACTOR, "gave up on a preview", { businessId: lead.id, detail: `${MAX_FAILED_BUILDS} builds in a row failed, so this lead is skipped.` });
}

/** Skipped before building: recorded with its reason, never retried and never flagged. */
async function finishSkipped(job: PreviewJob, lead: Business, body: Done) {
  await updateJob(job.id, { status: "failed", step: SKIPPED_STEP, ...results(body) });
  await record(ACTOR, "skipped a lead", { businessId: lead.id, detail: body.criticVerdict || "Their current site is already good." });
}

/** Stages where nobody has emailed the owner, so a new design can replace a preview whose site is gone. */
const REBUILD_WHEN_GONE: Business["stage"][] = ["new", "preview_built"];

/**
 * A redeploy that failed because the runner no longer has the site: a lead nobody has emailed gets a new design for a
 * founder to choose, and anyone who has seen the old preview reaches a founder. Any other failure is tried again on a
 * later poll, up to twice (oldPreviewsToPutBack).
 */
async function afterFailedRedeploy(job: PreviewJob, lead: Business, body: Done) {
  if (!body.siteGone) return;
  if (!lead.paidAt && REBUILD_WHEN_GONE.includes(lead.stage)) {
    await requestPreview(lead, ACTOR, NEW_DESIGN_NOTE);
    return;
  }
  await flagFailure(job, lead, body);
}

async function finishFailed(job: PreviewJob, lead: Business, body: Done) {
  if (body.skipped && job.kind === "preview") return finishSkipped(job, lead, body);
  if (job.kind === "redeploy") {
    await updateJob(job.id, { status: "failed", step: "Failed", ...results(body) });
    await record(ACTOR, "couldn't put an expired preview back up", { businessId: lead.id, detail: lastLines(body.logTail ?? "", 3) });
    return afterFailedRedeploy(job, lead, body);
  }
  await updateJob(job.id, { status: "failed", step: "Failed", ...results(body) });
  await record(ACTOR, job.kind === "launch" ? "launch failed" : "preview build failed", { businessId: lead.id, detail: lastLines(body.logTail ?? "", 3) });
  await retryOrGiveUp(job, lead, body);
}

const FAILED_HEADLINE: Record<JobKind, (name: string) => string> = {
  launch: (name) => `${name} couldn't go live`,
  preview: (name) => `${name}'s new site didn't build`,
  redeploy: (name) => `${name}'s preview link couldn't be put back up`,
};

const FAILED_DETAILS: Record<JobKind, string> = {
  preview: "Nothing was deployed, and the client still sees what they saw before.",
  launch: "Nothing was deployed, and the client still sees what they saw before.",
  redeploy: "The old preview was deleted after it got too old, and the runner no longer has the site it was built from, so its link opens nothing. Rebuild it, or tell the owner a new one is coming.",
};

async function flagFailure(job: PreviewJob, lead: Business, body: Done) {
  const log = body.logTail ?? "";
  const kind = job.kind as JobKind;
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: FAILED_HEADLINE[kind](lead.businessName),
    needs: "fix",
    ...diagnose(log, kind),
    topic: kind === "launch" ? "launch" : "build",
    urgent: false,
    details: `${FAILED_DETAILS[kind]}\n\n${failureLines(log)}`,
    options: [],
  });
}

async function finishWaiting(job: PreviewJob, lead: Business, body: Done) {
  const resume = body.resumeAt ? new Date(body.resumeAt) : new Date(Date.now() + PAUSE_WITHOUT_RESUME_MS);
  await updateJob(job.id, { status: "queued", step: "", claimedAt: null, startedAt: null, logTail: (body.logTail ?? "").slice(-LOG_TAIL_LIMIT) });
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
  const job = await claimedJob(id);
  await FINISHERS[body.status](job, await withBuildName(await leadForJob(job), body.business), body);
  return { ok: true, status: body.status === "waiting_for_usage" ? "queued" : body.status };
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
