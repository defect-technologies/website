"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { businessPath } from "@/lib/adminPaths";
import { businessById, updateBusiness } from "@/server/leads/businesses";
import { addAddress } from "@/server/leads/addAddress";
import { eraseBusiness } from "@/server/leads/erase";
import { removePreview } from "@/server/leads/retention";
import { takeDownTest } from "@/server/leads/takeDownTest";
import { createTestBusiness } from "@/server/leads/testBusinesses";
import { syncMail } from "@/server/mail/sync";
import { releaseUnsent, skipLead, unskipLead } from "@/server/outreach/send";
import { followBusiness } from "@/server/moved";
import { pipeline } from "@/server/pipeline";
import { retryBuild } from "@/server/runner/jobs";

const MAX_NOTE = 2000;
const LaneStep = z.coerce.number().int().positive();

async function businessIn(form: FormData) {
  return businessById(String(form.get("id") ?? ""));
}

export type NewTest = { errors: { name?: string; website?: string; note?: string }; failed?: string; values: { name: string; website: string; note: string } };

const TestBusiness = z.object({
  name: z.string().trim().min(1, "Give the test a name.").max(80, "Keep the name to 80 characters."),
  website: z
    .string()
    .trim()
    .transform((address) => (address && !/^https?:\/\//i.test(address) ? `https://${address}` : address))
    .pipe(z.union([z.literal(""), z.url({ protocol: /^https?$/, hostname: z.regexes.domain })], "Write a website address, such as example.com.")),
  note: z.string().trim().max(MAX_NOTE, `Keep the note to ${MAX_NOTE} characters.`),
});

/** Makes a test business, queues its build and opens its page. */
export async function createTestBusinessAction(_previous: NewTest, form: FormData): Promise<NewTest> {
  const founder = await requireFounder();
  const typed = (name: string) => String(form.get(name) ?? "");
  const values = { name: typed("name"), website: typed("website"), note: typed("note") };
  const parsed = TestBusiness.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return { errors: { name: fieldErrors.name?.[0], website: fieldErrors.website?.[0], note: fieldErrors.note?.[0] }, values };
  }
  const business = await createTestBusiness(parsed.data, founder.email);
  revalidatePath("/admin", "layout");
  redirect(businessPath(business.id));
}

/** A founder passes on a business: it goes to Closed and nothing more is built or sent for it. */
export async function passAction(form: FormData) {
  const founder = await requireFounder();
  const business = await businessIn(form);
  if (!business || ["paid", "live", "opted_out", "lost"].includes(business.stage)) return;
  await skipLead(business, founder, "Passed by a founder.");
  // Passing from the emails of Today stays there, which says who was passed and offers Undo.
  const at = LaneStep.safeParse(form.get("at"));
  if (!at.success) await followBusiness(business.id);
  revalidatePath("/admin", "layout");
  if (at.success) redirect(`/admin/today/emails?at=${at.data}&passed=${business.id}`);
}

/** A founder read the name on an email card and says it is the business's real name. */
export async function confirmNameAction(form: FormData) {
  const founder = await requireFounder();
  const business = await businessIn(form);
  if (!business) return;
  await updateBusiness(business.id, { nameConfirmedBy: founder.email });
  await record(founder.email, "confirmed the business name", { businessId: business.id, detail: business.businessName });
  revalidatePath("/admin", "layout");
}

/** A closed business goes back to the step it left. An opted-out business stays closed. */
export async function putBackAction(form: FormData) {
  const founder = await requireFounder();
  const business = await businessIn(form);
  if (!business || business.stage !== "lost") return;
  await unskipLead(business, founder);
  await followBusiness(business.id);
  revalidatePath("/admin", "layout");
}

/** Builds a failed site again. The builder is told to read what failed first. */
export async function retryBuildAction(form: FormData) {
  const founder = await requireFounder();
  const business = await businessIn(form);
  if (!business) return;
  await retryBuild(business, founder.email);
  await followBusiness(business.id);
  revalidatePath("/admin", "layout");
}

/** Every business whose build failed goes back in the queue. */
export async function retryFailedBuildsAction() {
  const founder = await requireFounder();
  const failed = (await pipeline()).rows.filter((row) => row.place.cause === "build_failed");
  for (const row of failed) await retryBuild(row.business, founder.email);
  if (failed.length) await record(founder.email, "put every failed build back in the queue", { detail: `${failed.length} builds` });
  revalidatePath("/admin", "layout");
}

export type EmailState = { error?: string; typed?: string };

export type NoteState = { ok: boolean; error?: string; savedAt?: number };

const Note = z.string().trim().min(1, "Write the note first.").max(MAX_NOTE, `Keep a note to ${MAX_NOTE} characters.`);

/** A founder's note about a business. It is kept in the business's events, where the bots read it too. */
export async function addNoteAction(businessId: string, _previous: NoteState, form: FormData): Promise<NoteState> {
  const founder = await requireFounder();
  const parsed = Note.safeParse(form.get("body"));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const business = await businessById(businessId);
  if (!business) return { ok: false, error: "That business no longer exists." };
  await record(founder.email, "note", { businessId, detail: parsed.data });
  revalidatePath("/admin", "layout");
  return { ok: true, savedAt: Date.now() };
}

/** A founder found a business's email address. Work that waited for one can start. */
export async function addEmailAction(businessId: string, _previous: EmailState, form: FormData): Promise<EmailState> {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return { error: "That business no longer exists." };
  const problem = await addAddress(business, String(form.get("email") ?? ""), founder.email);
  if (problem) return { error: problem, typed: String(form.get("email") ?? "") };
  revalidatePath("/admin", "layout");
  return {};
}

/** A founder takes over the emails of one business, or gives them back to its bot. */
export async function setFounderAnswersAction(businessId: string, founderAnswers: boolean) {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return;
  await updateBusiness(businessId, { founderAnswers });
  await record(founder.email, founderAnswers ? "took over the emails of this business" : "gave the emails back to the bot", { businessId });
  revalidatePath("/admin", "layout");
}

/** Reads Sent first: an email that did go out moves the lead on, and then nothing is released. */
export async function releaseUnsentAction(id: string) {
  const founder = await requireFounder();
  await syncMail();
  await releaseUnsent(id, founder);
  revalidatePath("/admin", "layout");
}

export async function setMonthlyReportAction(businessId: string, sends: boolean) {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return;
  await updateBusiness(businessId, { reportStoppedAt: sends ? null : new Date() });
  await record(founder.email, sends ? "turned the monthly report on" : "turned the monthly report off", { businessId });
  revalidatePath("/admin", "layout");
}

const GONE = { error: "That business no longer exists." };

export async function deletePreviewAction(businessId: string): Promise<{ error?: string }> {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return GONE;
  const removal = await removePreview(business, founder.email, "A founder pressed Delete preview.");
  revalidatePath("/admin", "layout");
  return removal.ok ? {} : { error: removal.error };
}

export async function takeDownTestAction(businessId: string): Promise<{ error?: string }> {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return GONE;
  const removal = await takeDownTest(business, founder.email);
  revalidatePath("/admin", "layout");
  return removal.ok ? {} : { error: removal.error };
}

export async function eraseBusinessAction(businessId: string): Promise<{ error?: string }> {
  const founder = await requireFounder();
  const business = await businessById(businessId);
  if (!business) return GONE;
  const erased = await eraseBusiness(business, founder.email);
  revalidatePath("/admin", "layout");
  if (!erased.ok) return { error: erased.error };
  redirect("/admin/pipeline");
}
