"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BOTS, BOT_LABEL } from "@/lib/bots";
import { NO_FAILURES } from "@/lib/previewJobs";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { createBotKey, revokeBotKey } from "@/server/bots/keys";
import { CriticSettingsInput, updateCriticSettings } from "@/server/review/criticSettings";
import { closeRunnerStopFlags } from "@/server/runner/faults";
import { updateRunnerSettings } from "@/server/runner/settings";

export type CreateKeyState = { key: string; bot: string; error: string };

const CreateKey = z.object({ bot: z.enum(BOTS), name: z.string().trim().min(1, "Give the key a name, like Grok Bot.").max(60) });

export async function createBotKeyAction(_previous: CreateKeyState, form: FormData): Promise<CreateKeyState> {
  const founder = await requireFounder();
  const parsed = CreateKey.safeParse({ bot: form.get("bot"), name: form.get("name") });
  if (!parsed.success) return { key: "", bot: String(form.get("bot") ?? ""), error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { key } = await createBotKey(parsed.data.bot, parsed.data.name, founder.email);
  await record(founder.email, "created a bot key", { detail: `${BOT_LABEL[parsed.data.bot]}: ${parsed.data.name}` });
  revalidatePath("/admin", "layout");
  return { key, bot: parsed.data.bot, error: "" };
}

export async function revokeBotKeyAction(form: FormData) {
  const founder = await requireFounder();
  const revoked = await revokeBotKey(String(form.get("id") ?? ""));
  if (revoked) await record(founder.email, "revoked a bot key", { detail: `${BOT_LABEL[revoked.bot]}: ${revoked.name}` });
  revalidatePath("/admin", "layout");
}

/** Lifts the pause set when Claude's usage limit was hit, and the stop set after repeated failures. */
export async function resumeRunnerAction() {
  const founder = await requireFounder();
  await updateRunnerSettings({ pausedUntil: null, stopped: null, failureStreak: NO_FAILURES }, founder.email);
  await closeRunnerStopFlags(founder.email);
  await record(founder.email, "resumed preview builds");
  revalidatePath("/admin", "layout");
}

const CriticKinds = CriticSettingsInput.pick({ apply: true });

/** The kinds of critic note the builder applies without a founder. */
export async function saveCriticSettingsAction(form: FormData) {
  const founder = await requireFounder();
  const parsed = CriticKinds.safeParse({ apply: form.getAll("apply") });
  if (!parsed.success) return;
  await updateCriticSettings(parsed.data, founder.email);
  await record(founder.email, "changed critic settings", { detail: `Applies without a founder: ${parsed.data.apply.join(", ") || "nothing"}` });
  revalidatePath("/admin", "layout");
}
