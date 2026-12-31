"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FlagStatus } from "@/lib/bots";
import { requireFounder } from "@/server/auth/session";
import { resolveFlag } from "@/server/bots/flags";
import { db } from "@/server/db/client";
import { flags, type Business, type Flag } from "@/server/db/schema";
import { handFlagToClaude } from "@/server/flags/claudeQueue";
import { handBackToClientCare } from "@/server/inbound/requests";
import { businessById } from "@/server/leads/businesses";
import { followBusiness } from "@/server/moved";
import { goLive } from "@/server/runner/goLive";
import { launchBlocker, retryBuild } from "@/server/runner/jobs";

const Resolution = z.object({
  id: z.uuid(),
  intent: z.enum(["answer", "fixed", "dismiss", "retry"]),
  answer: z.string().trim().max(4000).default(""),
});
type Resolution = z.infer<typeof Resolution>;

type Resolved = [Exclude<FlagStatus, "open">, string];

async function retryLaunch(lead: Business, founder: string): Promise<Resolved> {
  const blocker = launchBlocker(lead);
  if (blocker) return ["closed", `Not launched: ${blocker}`];
  await goLive(lead, founder);
  return ["fixed", "Retried the launch."];
}

async function retry(flag: Flag, founder: string): Promise<Resolved | null> {
  const lead = flag.businessId ? await businessById(flag.businessId) : null;
  if (!lead) return null;
  if (flag.topic === "launch") return retryLaunch(lead, founder);
  await retryBuild(lead, founder);
  return ["fixed", "Rebuilt the preview."];
}

const RESOLVE: Record<Resolution["intent"], (flag: Flag, input: Resolution, founder: string) => Promise<Resolved | null>> = {
  answer: async (_flag, { answer }) => (answer ? ["answered", answer] : null),
  fixed: async () => ["fixed", "Fixed."],
  dismiss: async () => ["closed", "Dismissed: nothing to do."],
  retry: (flag, _input, founder) => retry(flag, founder),
};

/** Hands an open flag to Claude: a Claude Code session picks it up within a few minutes (engine/ops/flag_worker.py). */
export async function handToClaudeAction(form: FormData) {
  const founder = await requireFounder();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  await handFlagToClaude(id.data, founder.email);
  revalidatePath("/admin", "layout");
}

/** One action for every button on a card: the button's intent says what it does. */
export async function resolveFlagAction(form: FormData) {
  const founder = await requireFounder();
  const parsed = Resolution.safeParse({ id: form.get("id"), intent: form.get("intent"), answer: form.get("answer") ?? "" });
  if (!parsed.success) return;
  const [flag] = await (await db()).select().from(flags).where(eq(flags.id, parsed.data.id));
  if (!flag || flag.status !== "open") return;
  const resolution = await RESOLVE[parsed.data.intent](flag, parsed.data, founder.email);
  if (!resolution) return;
  await resolveFlag(flag.id, resolution[0], resolution[1], founder.email);
  if (parsed.data.intent === "retry" && flag.businessId) await followBusiness(flag.businessId);
  if (resolution[0] === "answered") await handBackToClientCare(flag.id);
  revalidatePath("/admin", "layout");
}
