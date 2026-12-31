import "server-only";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { planDate, planHasEnded } from "@/lib/cancellation";
import { env } from "../env";
import { db } from "../db/client";
import { settings, type BotKey, type Business, type PreviewJob } from "../db/schema";
import { billingPortalLink } from "../integrations/stripe";
import { connected } from "../integrations/domainRecords";
import { record } from "../activity";
import { oldSiteLossesFor } from "../leads/oldSiteLosses";
import { activeJobFor, builtPreview, lastLaunch, latestJob, launchBlocker, previewBuiltBy, requestPreview } from "../runner/jobs";
import { goLive } from "../runner/goLive";
import { clientSite } from "../sites/clientSites";
import { signSiteToken } from "../sites/siteKeys";
import { actorOf, BotError } from "./http";
import { ownedLead } from "./leads";
import { previewLink } from "../outreach/compose";
import { ownerOf, requireOwnerApproval, requireOwnerMail, type WaitingChange } from "./ownerApproval";

/** Matches site-kit's editor session cookie, so the admin edits a live site exactly as an owner would. */
const SESSION_COOKIE = "defect_editor";
const SESSION_TYPE = "editor-session";
const SESSION_SECONDS = 5 * 60;
/** site-kit's review link: shows the owner their site's unpublished changes and lets them publish those. */
const REVIEW_TYPE = "review";
const REVIEW_DAYS = 14;

function requireBot(key: BotKey, bots: string[], what: string) {
  if (!bots.includes(key.bot)) throw new BotError(403, `Only ${bots.join(" and ")} ${what}.`);
}

function requireRunningPlan(lead: Business) {
  if (!planHasEnded(lead)) return;
  throw new BotError(409, `Their plan ended on ${planDate(lead.planEndsAt!)}. Don't change the site. To come back, they use welcomeLink.`);
}

async function runningClient(key: BotKey, id: string): Promise<Business> {
  const lead = await ownedLead(key, id);
  requireRunningPlan(lead);
  return lead;
}

export const CorrectionsBody = z.object({ request: z.string().trim().min(1).max(4000) });

/** POST /leads/:id/corrections: rebuilds the preview with the client's words as the note. A launched site goes live again only through POST /leads/:id/publish. */
export async function requestCorrections(key: BotKey, id: string, body: z.infer<typeof CorrectionsBody>) {
  requireBot(key, ["onboarding", "client_care"], "send corrections to the builder");
  const lead = await runningClient(key, id);
  const note = `The owner asked for these changes, in their own words. Make exactly these and nothing else:\n\n${body.request}`;
  const { job, created, noted } = await requestPreview(lead, actorOf(key), note);
  return { ok: true, jobId: job.id, alreadyRunning: !created, status: job.status, noteSaved: created || noted };
}

/** POST /leads/:id/launch: puts a paid client's site live on its own project, at their domain or else its free defect.tech address. */
export async function requestLaunch(key: BotKey, id: string) {
  requireBot(key, ["onboarding"], "launch sites");
  const lead = await ownedLead(key, id);
  const blocker = launchBlocker(lead);
  if (blocker) throw new BotError(409, blocker);
  await requireOwnerMail(lead);
  const { job, created } = await goLive(lead, actorOf(key));
  if (job.kind !== "launch") throw new BotError(409, "A build for this lead is still running. Launch once it's done.");
  return { ok: true, jobId: job.id, alreadyRunning: !created, status: job.status };
}

function jobState(job: PreviewJob | null) {
  if (!job) return null;
  return { status: job.status, requestedBy: job.requestedBy, note: job.note, requestedAt: job.createdAt, finishedAt: job.finishedAt };
}

/** A newer build than the one the owner's link shows waits for a founder before the owner sees it. */
const isHeld = (lead: Business, build: PreviewJob) => build.status === "done" && Boolean(build.previewUrl) && Boolean(lead.previewUrl) && build.previewUrl !== lead.previewUrl;

/** The latest launch's progress, with the address and records of the last one that worked. */
async function launchState(lead: Business, latest: PreviewJob) {
  const done = (await lastLaunch(lead.id))?.result;
  return {
    ...jobState(latest)!,
    liveUrl: done?.liveUrl ?? "",
    records: done?.records ?? [],
    domainConnected: done ? await connected(done.records) : false,
  };
}

/** The lead's latest preview build and launch, as a bot needs them to know what to tell the client. */
export async function buildAndLaunchState(lead: Business) {
  const [build, launch, oldSiteLosses] = await Promise.all([latestJob(lead.id, "preview"), latestJob(lead.id, "launch"), oldSiteLossesFor(lead)]);
  return {
    previewBuild: build && { ...jobState(build)!, previewUrl: build.previewUrl, held: isHeld(lead, build) },
    launch: launch && (await launchState(lead, launch)),
    oldSiteLosses,
  };
}

async function editorCookie(lead: Business, actor: string): Promise<string> {
  const token = await signSiteToken({ slug: lead.slug, type: SESSION_TYPE, subject: actor, lifetime: `${SESSION_SECONDS}s` });
  if (!token) throw new BotError(503, "There is no editor key for this site on the admin, so it can't be edited yet.");
  return `${SESSION_COOKIE}=${token}`;
}

/** The kit's actor pattern allows letters, digits and dashes after bot:. */
const editorActor = (key: BotKey) => `bot:${key.bot.replace(/_/g, "-")}`;

/** The launched site's own vercel.app address, which answers even before the owner's domain points at it. */
async function launchedUrl(lead: Business): Promise<string> {
  const launch = await lastLaunch(lead.id);
  if (!launch) throw new BotError(409, "This site hasn't launched, so there's no live content to read or change.");
  return launch.result.liveUrl;
}

/** A change waiting for the owner's review: one part of the site, what it would become, and our notes. */
type ProposalView = { part: string; label: string; document: unknown; notes: string; proposedBy: string; updatedAt: string };

type EditorReply = { ok: boolean; message: string; issues?: unknown; proposed?: unknown; proposals?: ProposalView[] };

async function callEditor(key: BotKey, lead: Business, request: unknown) {
  const response = await fetch(new URL("/edit/api", await launchedUrl(lead)), {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await editorCookie(lead, editorActor(key)) },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20_000),
  });
  const reply = (await response.json().catch(() => null)) as EditorReply | null;
  if (!reply) throw new BotError(502, `The live site answered ${response.status} without a result. Try again on the next run.`);
  return reply;
}

/** GET /leads/:id/content: every page, business detail and theme setting on the live site. */
export async function readContent(key: BotKey, id: string) {
  requireBot(key, ["client_care"], "read live sites");
  const lead = await ownedLead(key, id);
  const reply = await callEditor(key, lead, { action: "read" });
  if (!reply.ok) throw new BotError(502, reply.message);
  return {
    content: reply.proposed,
    waiting: reply.proposals ?? [],
    keys: "Change one part with POST /leads/<id>/content: key is theme, module:<name> (like module:hours) or page:<path> (like page:/ or page:/about), document is the whole new value for that part, and notes says in a sentence what changed. content is what's live plus every change still waiting for the owner's review (listed in waiting), so build on it. The owner's own unpublished edits are never in it.",
  };
}

export const ContentBody = z.object({ key: z.string().trim().min(1).max(200), document: z.unknown(), notes: z.string().trim().max(500).optional() });

const PART = /^(theme|module:[a-zA-Z]+|page:\/[a-z0-9/-]*)$/;

/** Every change is a proposal: it waits apart from the owner's own edits and goes live only once they approve it. */
function editorRequest({ key, document, notes }: z.infer<typeof ContentBody>) {
  if (!PART.test(key)) throw new BotError(400, `"${key}" isn't a content key. Use theme, module:<name> or page:<path>.`);
  return { action: "propose", part: key, document, notes };
}

/** POST /leads/:id/content: saves one changed document for the owner's review, through the site's own editor checks. */
export async function changeContent(key: BotKey, id: string, body: z.infer<typeof ContentBody>) {
  requireBot(key, ["client_care"], "change live sites");
  const lead = await runningClient(key, id);
  const reply = await callEditor(key, lead, editorRequest(body));
  if (!reply.ok) throw new BotError(422, `${reply.message} ${JSON.stringify(reply.issues ?? [])}`);
  return { ok: true, message: `${reply.message} It isn't live yet: send the owner a review link (POST /leads/<id>/review-link).` };
}

const reviewPath = (lead: Pick<Business, "slug">) => `/review/${lead.slug}`;

/** POST /leads/:id/review-link: a link, good for 14 days, where the owner sees the waiting changes on their site and can publish them. */
export async function reviewLink(key: BotKey, id: string) {
  requireBot(key, ["client_care"], "send review links");
  const lead = await runningClient(key, id);
  const owner = await ownerOf(lead);
  if (!owner) throw new BotError(409, "This client has no owner email on file, so a review link can't name who approves. Flag it for a founder.");
  if (!(await clientSite(lead.slug))) throw new BotError(409, "This client has no site on file. Flag it for a founder.");
  if (!lead.siteUrl) await launchedUrl(lead);
  const token = await signSiteToken({ slug: lead.slug, type: REVIEW_TYPE, subject: owner, lifetime: `${REVIEW_DAYS}d` });
  if (!token) throw new BotError(503, "There is no editor key for this site on the admin, so review links can't be made yet.");
  const url = new URL(reviewPath(lead), env.siteUrl());
  url.searchParams.set("token", token);
  return { url: url.toString(), expiresInDays: REVIEW_DAYS };
}

export { ownerOf };

export const PublishBody = z.preprocess((value) => value ?? {}, z.object({ approvedPreview: z.url().optional() }));

/** The preview whose design is on the live site, or empty when no launch recorded one. */
async function liveDesign(lead: Business): Promise<string> {
  return (await lastLaunch(lead.id))?.result.approvedPreview ?? "";
}

/** The design to relaunch with: the preview the owner said yes to, when it is still theirs and not live already. */
async function designToPublish(lead: Business, approved: string | undefined): Promise<string | null> {
  if (!approved) return null;
  if (approved !== lead.previewUrl) throw new BotError(409, "Their preview changed since they looked. Send them previewLink again.");
  if (approved === (await liveDesign(lead))) return null;
  if (await activeJobFor(lead.id)) throw new BotError(409, "A build or launch is running. Publish on a later run.");
  return approved;
}

/** Whether a design newer than the live one waits. A launch that recorded no preview is compared by when the preview was built. */
async function newDesignWaits(lead: Business): Promise<boolean> {
  const launch = await lastLaunch(lead.id);
  if (!launch) return false;
  const live = launch.result.approvedPreview;
  if (live) return live !== lead.previewUrl;
  return Boolean(launch.finishedAt) && builtPreview(lead.id, lead.previewUrl, launch.finishedAt!);
}

/** Content changes published without a design leave the bot a reminder when a new design still waits. */
async function waitingDesignHint(lead: Business): Promise<string> {
  return (await newDesignWaits(lead)) ? " A new design is not live. If their yes was about it, call publish again with approvedPreview." : "";
}

/** When the preview the owner is being asked about finished building. */
async function designBuiltAt(lead: Business): Promise<Date> {
  return (await previewBuiltBy(lead.id, lead.previewUrl))?.finishedAt ?? lead.previewBuiltAt ?? new Date(0);
}

/** What waits for the owner's answer: the newest content change on their review page, and the new design at its preview. */
async function waitingChanges(lead: Business, proposals: ProposalView[], design: string | null): Promise<WaitingChange[]> {
  const waiting: WaitingChange[] = [];
  const newest = Math.max(...proposals.map((proposal) => new Date(proposal.updatedAt).getTime()));
  if (proposals.length) waiting.push({ madeAt: new Date(newest), links: [`${reviewPath(lead)}?`] });
  if (design) waiting.push({ madeAt: await designBuiltAt(lead), links: [new URL(previewLink(lead)).pathname, design] });
  return waiting;
}

async function successfulReply(key: BotKey, lead: Business, request: unknown): Promise<EditorReply> {
  const reply = await callEditor(key, lead, request);
  if (!reply.ok) throw new BotError(502, reply.message);
  return reply;
}

/**
 * POST /leads/:id/publish: once the owner answers our email about them, puts our waiting changes live, and the new
 * design when the bot names the preview they approved. The owner's own unpublished edits stay theirs.
 */
export async function publishChanges(key: BotKey, id: string, { approvedPreview }: z.infer<typeof PublishBody>) {
  requireBot(key, ["client_care"], "publish changes");
  const lead = await runningClient(key, id);
  const design = await designToPublish(lead, approvedPreview);
  const hint = approvedPreview ? "" : await waitingDesignHint(lead);
  const { proposals = [] } = await successfulReply(key, lead, { action: "read" });
  const waiting = await waitingChanges(lead, proposals, design);
  if (!waiting.length) return { ok: true, message: `Nothing was waiting for review.${hint}`, relaunching: false };
  const approval = await requireOwnerApproval(lead, waiting);
  const reply = await successfulReply(key, lead, { action: "applyProposal" });
  await record(actorOf(key), "published changes the owner approved", { businessId: lead.id, detail: `Their reply: "${approval.body.slice(0, 200)}"` });
  if (!design) return { ok: true, message: `${reply.message}${hint}`, relaunching: false };
  await requestPreview(lead, actorOf(key), "Publish the design changes the owner approved.", "launch");
  return { ok: true, message: `${reply.message} The rebuilt design is going live: check launch.status.`, relaunching: true };
}

/** POST /leads/:id/discard-changes: drops our waiting changes when the owner turns them down. Nothing on the site changes. */
export async function discardChanges(key: BotKey, id: string) {
  requireBot(key, ["client_care"], "drop waiting changes");
  const lead = await ownedLead(key, id);
  const reply = await callEditor(key, lead, { action: "discardProposal" });
  if (!reply.ok) throw new BotError(502, reply.message);
  return { ok: true, message: reply.message };
}

const billingLinkKey = (url: string) => `billing.link.${createHash("sha256").update(url).digest("hex")}`;

/** Whether the admin made this billing page for this lead, which is the only kind a bot may email. */
export async function hasIssuedBillingLink(leadId: string, url: string): Promise<boolean> {
  const [issued] = await (await db()).select({ value: settings.value }).from(settings).where(eq(settings.key, billingLinkKey(url)));
  return issued?.value === leadId;
}

/** POST /leads/:id/billing-link: a one-time Stripe page where the client updates their card, sees invoices, switches plans or cancels. */
export async function billingLink(key: BotKey, id: string) {
  requireBot(key, ["client_care", "onboarding"], "send billing links");
  const lead = await ownedLead(key, id);
  if (!lead.stripeCustomerId) throw new BotError(409, "This lead has no Stripe customer, so there's no billing page. Flag it for a founder.");
  const url = await billingPortalLink(lead.stripeCustomerId, lead.siteUrl || "https://defect.tech");
  await (await db()).insert(settings).values({ key: billingLinkKey(url), value: lead.id }).onConflictDoNothing();
  return { url };
}
