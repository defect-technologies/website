"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nameProblem, nameProblemFix } from "@/lib/businessName";
import { isTest } from "@/lib/testBusiness";
import { asClause } from "@/lib/emailTemplate";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { STAGES, type Business } from "@/server/db/schema";
import { BRAND_FILE_TYPES, MAX_BRAND_FILE_BYTES } from "@/lib/brandFiles";
import { isUploadFor, removeBrandFile, saveBrandFile } from "@/server/leads/brandFiles";
import { businessById, updateBusiness } from "@/server/leads/businesses";
import { founderLaunchBlocker } from "@/server/leads/testBusinesses";
import { importLeads } from "@/server/leads/import";
import { ensurePriceArm } from "@/server/leads/priceArm";
import { goLive } from "@/server/runner/goLive";
import { builtPreview, isActive, jobById, removeQueuedLaunch, requestPreview, runNext, updateJob } from "@/server/runner/jobs";
import { closeFlagsOn } from "@/server/bots/flags";
import { followBusiness } from "@/server/moved";
import { BUILD_ANYWAY_NOTE } from "@/lib/previewJobs";

export type FormResult = { ok: boolean; message: string };

const MAX_CSV_BYTES = 5 * 1024 * 1024;

export async function importAction(_previous: FormResult, form: FormData): Promise<FormResult> {
  const founder = await requireFounder();
  const file = form.get("csv");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose the leads.csv the lead finder wrote." };
  if (file.size > MAX_CSV_BYTES) return { ok: false, message: "That file is over 5 MB. Is it the right one?" };
  const { added, skipped } = await importLeads(await file.text());
  await record(founder.email, "imported leads", { detail: `${added} added, ${skipped} skipped` });
  revalidatePath("/admin", "layout");
  return { ok: true, message: `Added ${added}. Skipped ${skipped} that are already in the pipeline or asked not to be contacted.` };
}

const optionalUrl = z.union([z.literal(""), z.url({ protocol: /^https?$/ })]);

const LeadEdit = z.object({
  businessName: z.string().trim().min(1).max(200),
  ownerFirstName: z.string().trim().max(60),
  email: z.union([z.literal(""), z.email()]),
  priceArm: z.enum(["", "59", "79"]).transform((value) => (value ? Number(value) : null)),
  stage: z.enum(STAGES),
  emailProblem: z.string().trim().max(300),
  previewUrl: optionalUrl,
  ownerEmail: z.union([z.literal(""), z.email()]),
  siteUrl: optionalUrl,
  vercelProjectId: z.string().trim().max(100),
  note: z.string().max(4000),
  confirmName: z.literal("on").optional(),
});

/** A founder vouches for the name by writing a new one or ticking the box, unless it still reads as a placeholder. */
function nameConfirmation(business: Business, name: string, ticked: boolean, founder: string): { nameConfirmedBy: string; warning: string } {
  const problem = nameProblem(name, business);
  if (problem) return { nameConfirmedBy: "", warning: ` ${nameProblemFix(name, problem)}` };
  const vouched = ticked || name !== business.businessName;
  return { nameConfirmedBy: vouched ? founder : business.nameConfirmedBy, warning: "" };
}

/** A lead's price is assigned once. After its preview shows it, it changes only through a rebuild at the new price. */
function priceChangeProblem(business: Business, arm: number | null): string | null {
  if (arm === business.priceArm) return null;
  if (arm === null) return "A lead keeps its price once it has one. Pick $59 or $79.";
  if (business.paidAt) return "This client already pays their price at Stripe, so it can't change here.";
  if (business.previewUrl) return `The preview shows $${business.priceArm} a month. Use "Rebuild at $${arm} a month" so the preview, welcome page and checkout agree.`;
  return null;
}

export async function saveLeadAction(id: string, _previous: FormResult, form: FormData): Promise<FormResult> {
  const founder = await requireFounder();
  const business = await businessById(id);
  if (!business) return { ok: false, message: "That business no longer exists." };
  if (isTest(business)) return { ok: false, message: "A test business keeps the details it was made with." };
  const parsed = LeadEdit.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: z.prettifyError(parsed.error) };
  const { confirmName, ...edited } = parsed.data;
  const priceProblem = priceChangeProblem(business, edited.priceArm);
  if (priceProblem) return { ok: false, message: priceProblem };
  const fields = { ...edited, emailProblem: edited.emailProblem ? asClause(edited.emailProblem) : "" };
  const { nameConfirmedBy, warning } = nameConfirmation(business, fields.businessName, Boolean(confirmName), founder.email);
  const launched = fields.stage === "live" && !business.launchedAt ? { launchedAt: new Date() } : {};
  await updateBusiness(id, { ...fields, nameConfirmedBy, ...launched });
  // A preview link pasted by hand needs the price its welcome page and checkout will charge.
  const saved = await businessById(id);
  if (saved?.previewUrl) await ensurePriceArm(saved);
  await record(founder.email, "edited lead", { businessId: id });
  revalidatePath("/admin", "layout");
  return { ok: true, message: `Saved.${warning}` };
}

const PriceRebuildForm = z.object({ id: z.uuid(), priceArm: z.enum(["59", "79"]).transform(Number) });

/**
 * Moves an unsent lead to the other price and rebuilds its preview, so the banner, welcome page and checkout keep
 * showing one price. Once the owner has been emailed a price or has paid one, it stays.
 */
export async function changePriceAndRebuildAction(form: FormData) {
  const founder = await requireFounder();
  const parsed = PriceRebuildForm.safeParse(Object.fromEntries(form));
  const lead = parsed.success ? await businessById(parsed.data.id) : null;
  if (!parsed.success || !lead || lead.paidAt || lead.firstSentAt || lead.priceArm === parsed.data.priceArm) return;
  const arm = parsed.data.priceArm;
  await updateBusiness(lead.id, { priceArm: arm });
  await record(founder.email, "changed the price", { businessId: lead.id, detail: `$${lead.priceArm ?? "none"} to $${arm} a month` });
  await requestPreview({ ...lead, priceArm: arm }, founder.email, `The price changed to $${arm} a month. Build the preview again so its banner and checkout link show $${arm}.`);
  await followBusiness(lead.id);
  revalidatePath("/admin", "layout");
}

/** Queues a build on the preview runner, optionally with a founder's note for a rebuild. `anyway`: the runner skipped it before. */
export async function requestPreviewAction(form: FormData) {
  const founder = await requireFounder();
  const lead = await businessById(String(form.get("id") ?? ""));
  if (!lead) return;
  const written = String(form.get("note") ?? "").trim().slice(0, 2000);
  const note = written || (form.has("anyway") && !lead.previewUrl ? BUILD_ANYWAY_NOTE : "");
  await requestPreview(lead, founder.email, note);
  await followBusiness(lead.id);
  revalidatePath("/admin", "layout");
}

/** Queues a launch on the runner. When it finishes, the site is added to Sites so its owner can sign in at /edit. */
export async function launchSiteAction(form: FormData) {
  const founder = await requireFounder();
  const lead = await businessById(String(form.get("id") ?? ""));
  if (!lead || founderLaunchBlocker(lead)) return;
  await goLive(lead, founder.email);
  await followBusiness(lead.id);
  revalidatePath("/admin", "layout");
}

/**
 * A founder has looked at a held preview and it's fine: one the design critic held back goes to the outreach
 * queue; a new one for an owner who already has a preview becomes the one their link shows.
 */
export async function approvePreviewAction(form: FormData) {
  const founder = await requireFounder();
  const lead = await businessById(String(form.get("id") ?? ""));
  const preview = String(form.get("preview") ?? "");
  if (!lead) return;
  if (lead.stage !== "new") {
    if (!(await builtPreview(lead.id, preview))) return;
    await updateBusiness(lead.id, { previewUrl: preview });
    await record(founder.email, "showed the owner a new preview", { businessId: lead.id, detail: preview });
  } else {
    if (!lead.previewUrl) return;
    await updateBusiness(lead.id, { stage: "preview_built" });
    await record(founder.email, "approved the preview", { businessId: lead.id });
  }
  await closeFlagsOn(lead.id, ["preview-review"], "A founder marked the preview ready to send.", founder.email);
  await followBusiness(lead.id);
  revalidatePath("/admin", "layout");
}

const UploadedBrandFile = z.object({
  leadId: z.uuid(),
  url: z.url({ protocol: /^https$/ }),
  name: z.string().trim().min(1).max(200),
  contentType: z.enum(BRAND_FILE_TYPES),
  size: z.number().int().positive().max(MAX_BRAND_FILE_BYTES),
});

/** Records a file the browser just uploaded to Blob, once we've checked it landed in this lead's folder. */
export async function saveBrandFileAction(file: z.input<typeof UploadedBrandFile>): Promise<FormResult> {
  const founder = await requireFounder();
  const parsed = UploadedBrandFile.safeParse(file);
  if (!parsed.success || !isUploadFor(parsed.data.url, parsed.data.leadId)) return { ok: false, message: "That upload didn't come through. Try it again." };
  const { leadId, ...rest } = parsed.data;
  try {
    await saveBrandFile({ businessId: leadId, ...rest }, founder.email);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Couldn't save that file." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: "" };
}

export async function removeBrandFileAction(leadId: string, form: FormData) {
  const founder = await requireFounder();
  await removeBrandFile(String(form.get("id") ?? ""), leadId, founder.email);
  revalidatePath("/admin", "layout");
}

const JobChoice = z.object({ id: z.uuid(), intent: z.enum(["requeue", "fail"]) });

/** A founder wants a queued build taken next, ahead of everything else in the queue. */
export async function runNextAction(form: FormData) {
  const founder = await requireFounder();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const job = await jobById(id.data);
  if (job && (await runNext(job.id))) await record(founder.email, "moved a build to the front of the queue", { businessId: job.businessId });
  revalidatePath("/admin", "layout");
}

/** A founder takes a launch back out of the queue, so the client can ask for it again. */
export async function removeQueuedLaunchAction(form: FormData) {
  const founder = await requireFounder();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const job = await removeQueuedLaunch(id.data);
  if (job) await record(founder.email, "took a launch out of the queue", { businessId: job.businessId, detail: `Requested by ${job.requestedBy}` });
  revalidatePath("/admin", "layout");
}

/** A job the runner abandoned: put it back at the end of the queue (it resumes where it stopped), or give up on it. */
export async function settleAbandonedJobAction(form: FormData) {
  const founder = await requireFounder();
  const parsed = JobChoice.safeParse({ id: form.get("id"), intent: form.get("intent") });
  if (!parsed.success) return;
  const job = await jobById(parsed.data.id);
  if (!job || !isActive(job.status)) return;
  const requeue = parsed.data.intent === "requeue";
  await updateJob(job.id, requeue ? { status: "queued", createdAt: new Date(), claimedAt: null, startedAt: null, step: "" } : { status: "failed", finishedAt: new Date(), step: "Stopped by a founder: the runner had abandoned it" });
  await record(founder.email, requeue ? "put an abandoned build back in the queue" : "marked an abandoned build failed", { businessId: job.businessId });
  await followBusiness(job.businessId);
  revalidatePath("/admin", "layout");
}

/** Points a lead's emails at an earlier (or later) version of its preview. */
export async function switchPreviewVersionAction(form: FormData) {
  const founder = await requireFounder();
  const businessId = String(form.get("businessId") ?? "");
  const url = String(form.get("url") ?? "");
  if (!businessId || !url.startsWith("https://")) return;
  await updateBusiness(businessId, { previewUrl: url });
  await record(founder.email, "switched preview version", { businessId, detail: url });
  revalidatePath("/admin", "layout");
}
