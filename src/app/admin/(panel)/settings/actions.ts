"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildersPhrase, fillTemplate, templateProblems, type TemplateValues } from "@/lib/emailTemplate";
import { listFromLines, MOST_SEARCHES_PER_NIGHT } from "@/lib/research";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { deliverCold } from "@/server/mail/outbox";
import { researchSettings, updateResearchSettings } from "@/server/research";
import { updateCriticSettings } from "@/server/review/criticSettings";
import { updateRunnerSettings } from "@/server/runner/settings";
import { outreachSettings, updateOutreachSettings } from "@/server/settings";
import { saveSpotCheckSettings } from "@/server/spotChecks";

export type SettingResult = { ok: boolean; message: string };

const onOff = z.boolean();
const whole = (least: number, most: number) => z.coerce.number().int().min(least).max(most);
const lines = z.string().max(6000).transform(listFromLines).pipe(z.array(z.string().max(120)).max(40));
const bookingPage = z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use the https:// address of the booking page." })]);

type Saver<Value> = { accepts: z.ZodType<Value>; save: (value: Value, by: string) => Promise<unknown>; says: (value: Value) => string };

const setting = <Value>(accepts: z.ZodType<Value>, save: Saver<Value>["save"], says: Saver<Value>["says"]): Saver<Value> => ({ accepts, save, says });

const state = (on: boolean) => (on ? "on" : "off");

/** A reason a value can't be saved that the founder can do something about. */
class SettingProblem extends Error {}

/** The search adds businesses only when it has somewhere to look. */
async function switchSearch(enabled: boolean, by: string) {
  const current = await researchSettings();
  if (enabled && !(current.niches.length && current.areas.length)) throw new SettingProblem("Add one niche and one area or more before you start the search.");
  return updateResearchSettings({ enabled }, by);
}

/** Every value Settings > Automation changes, each with what it accepts, how it is saved and what the activity log says. */
const SETTINGS = {
  "search.enabled": setting(onOff, switchSearch, (on) => `nightly search ${state(on)}`),
  "search.searchesPerNight": setting(whole(1, MOST_SEARCHES_PER_NIGHT), (searchesPerNight, by) => updateResearchSettings({ searchesPerNight }, by), (count) => `${count} searches a night`),
  "search.niches": setting(lines, (niches, by) => updateResearchSettings({ niches }, by), (list) => `${list.length} niches`),
  "search.areas": setting(lines, (areas, by) => updateResearchSettings({ areas }, by), (list) => `${list.length} areas`),
  "runner.designBoards": setting(onOff, (designBoards, by) => updateRunnerSettings({ designBoards }, by), (on) => `three designs before a build ${state(on)}`),
  "runner.mostDesignsWaiting": setting(whole(1, 100), (mostDesignsWaiting, by) => updateRunnerSettings({ mostDesignsWaiting }, by), (count) => `at most ${count} designs waiting`),
  "runner.autoQueue": setting(onOff, (autoQueue, by) => updateRunnerSettings({ autoQueue }, by), (on) => `builds for new businesses ${state(on)}`),
  "runner.dailyCap": setting(whole(0, 100), (dailyCap, by) => updateRunnerSettings({ dailyCap }, by), (count) => `${count} builds a day`),
  "runner.tellFounders": setting(onOff, (tellFounders, by) => updateRunnerSettings({ tellFounders }, by), (on) => `emails when something waits ${state(on)}`),
  "runner.outreachPicksPreviews": setting(onOff, (outreachPicksPreviews, by) => updateRunnerSettings({ outreachPicksPreviews }, by), (on) => `Outreach bot may ask for previews ${state(on)}`),
  "critics.enabled": setting(onOff, (enabled, by) => updateCriticSettings({ enabled }, by), (on) => `critics on each build ${state(on)}`),
  "checks.percent": setting(z.coerce.number().min(0).max(100), (percent, by) => saveSpotCheckSettings({ share: percent / 100 }, by), (percent) => `${percent}% of sites picked for a spot check`),
  "send.autoSend": setting(onOff, (autoSend, by) => updateOutreachSettings({ autoSend }, by), (on) => `auto-send ${state(on)}`),
  "send.dailyLimit": setting(whole(1, 50), (dailyLimit, by) => updateOutreachSettings({ dailyLimit }, by), (count) => `${count} emails a day`),
  "send.followUpAfterDays": setting(whole(1, 30), (followUpAfterDays, by) => updateOutreachSettings({ followUpAfterDays }, by), (days) => `follow-up after ${days} days`),
  "send.callLink": setting(bookingPage, (callLink, by) => updateOutreachSettings({ callLink }, by), (link) => (link ? "booking page changed" : "booking page removed")),
};

export type SettingName = keyof typeof SETTINGS;

/** Saves one value of Settings > Automation, where it was changed. */
export async function saveSettingAction(name: SettingName, value: string | boolean): Promise<SettingResult> {
  const founder = await requireFounder();
  const saver = SETTINGS[name] as Saver<unknown> | undefined;
  if (!saver) return { ok: false, message: "That setting does not exist." };
  const parsed = saver.accepts.safeParse(value);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That value is not valid." };
  try {
    await saver.save(parsed.data, founder.email);
  } catch (error) {
    if (error instanceof SettingProblem) return { ok: false, message: error.message };
    throw error;
  }
  await record(founder.email, "changed a setting", { detail: saver.says(parsed.data) });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

const Emails = z.object({
  subject: z.string().trim().min(1, "Write the subject of the first email.").max(200),
  firstEmail: z.string().trim().min(1, "Write the first email.").max(2000),
  followUp: z.string().trim().min(1, "Write the follow-up.").max(2000),
  requestSubject: z.string().trim().min(1, "Write the subject of the email to a business that asked us.").max(200),
  requestEmail: z.string().trim().min(1, "Write the email to a business that asked us.").max(2000),
  senderName: z.string().trim().min(1, "Write the sender's name.").max(80),
  mailingAddress: z.string().trim().max(200),
}).superRefine((emails, context) => {
  for (const message of templateProblems(emails)) context.addIssue({ code: "custom", message });
});

/** The three emails the admin writes from a template, and who they come from. */
export async function saveEmailsAction(_previous: SettingResult, form: FormData): Promise<SettingResult> {
  const founder = await requireFounder();
  const parsed = Emails.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the emails." };
  await updateOutreachSettings(parsed.data, founder.email);
  await record(founder.email, "edited the outreach template");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

const TEST_VALUES: Omit<TemplateValues, "sender" | "address"> = {
  first_name: "Maria",
  business: "Marigold Bakery",
  problem: "your site still says © 2021 and gets cut off on phones",
  link: "https://defect.tech/p/k3m9q2xa",
  price: "59",
  offer: "",
  builders: buildersPhrase("Wix"),
};

const TestEmail = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(2000) });

/** Sends the email as it is written now, filled for a made-up bakery, to the founder who asked. Nothing is saved. */
export async function sendTestEmailAction(email: { subject: string; body: string }): Promise<SettingResult> {
  const founder = await requireFounder();
  const parsed = TestEmail.safeParse(email);
  if (!parsed.success) return { ok: false, message: "Write the subject and the email first." };
  const settings = await outreachSettings();
  const values: TemplateValues = { ...TEST_VALUES, sender: settings.senderName, address: settings.mailingAddress || "{address}" };
  try {
    await deliverCold((from) => ({ from: { name: settings.senderName, email: from?.email ?? "outbox@dev.localhost" }, to: founder.email, subject: `Test: ${fillTemplate(parsed.data.subject, values)}`, body: fillTemplate(parsed.data.body, values), threadId: null, inReplyTo: null }));
  } catch (error) {
    return { ok: false, message: `Nothing was sent. ${(error as Error).message}` };
  }
  return { ok: true, message: `Sent to ${founder.email}.` };
}
