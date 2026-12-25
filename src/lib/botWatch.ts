import { BOT_LABEL, BOTS, ownerOfStage, type Bot } from "./bots";
import type { Stage } from "./stages";

/**
 * How long each bot may go without checking in before the founders hear about it. Outreach, Onboarding and Client
 * care run every 10 to 30 minutes, the Overseer hourly, and the runner asks for work every few seconds. The admin
 * looks every 30 minutes, so an alert arrives within half an hour of these limits.
 */
export const LATE_AFTER_MINUTES: Record<Bot, number> = {
  outreach: 75,
  onboarding: 75,
  client_care: 75,
  overseer: 150,
  runner: 45,
};

const HOUR_MS = 60 * 60_000;
/** Longer than the overnight reply window, 8 PM to 9:30 AM, so a working bot has had its turn. */
const UNANSWERED_AFTER_MS = 16 * HOUR_MS;
/** Older than this and the conversation has gone cold. */
const UNANSWERED_UNTIL_MS = 14 * 24 * HOUR_MS;
const AWAITING_STAGES: Stage[] = ["replied", "paid", "live"];

export type BotWatchChanges = { stopped: Bot[]; recovered: Bot[] };

/**
 * When a key's bot was last running: its newest check-in or any other call. A bot that works but leaves out the
 * check-in at the end of its run has not stopped.
 */
export function lastSeenAt({ lastHeartbeatAt, lastUsedAt }: { lastHeartbeatAt: Date | null; lastUsedAt: Date | null }): Date | null {
  if (!lastHeartbeatAt || !lastUsedAt) return lastHeartbeatAt ?? lastUsedAt;
  return lastHeartbeatAt > lastUsedAt ? lastHeartbeatAt : lastUsedAt;
}

/** Whether a bot has gone longer without a check-in than its routine allows. */
export const isLate = (bot: Bot, lastCheckIn: Date, now: Date) => now.getTime() - lastCheckIn.getTime() > LATE_AFTER_MINUTES[bot] * 60_000;

/** A bot with no key, one that never checked in and one that is late will not answer anybody. */
export function botNotWorking(lastCheckIns: Map<Bot, Date | null>, bot: Bot, now: Date): boolean {
  const lastCheckIn = lastCheckIns.get(bot);
  return !lastCheckIn || isLate(bot, lastCheckIn, now);
}

export type Conversation = { lastDirection: "in" | "out" | null; lastAt: Date | null; stage: Stage; founderAnswers: boolean };

/** Whether a person wrote and it now takes a founder to answer them. */
export function needsFounder({ lastDirection, lastAt, stage, founderAnswers }: Conversation, lastCheckIns: Map<Bot, Date | null>, now: Date): boolean {
  if (lastDirection !== "in" || !lastAt || !AWAITING_STAGES.includes(stage)) return false;
  const waited = now.getTime() - lastAt.getTime();
  if (waited >= UNANSWERED_UNTIL_MS) return false;
  const bot = ownerOfStage(stage);
  return founderAnswers || !bot || botNotWorking(lastCheckIns, bot, now) || waited > UNANSWERED_AFTER_MS;
}

/**
 * Which bots just stopped checking in and which just came back. A bot with no key is not set up, so it is never late.
 * A bot already reported stays quiet until it checks in again, so one outage sends one email.
 */
export function botWatchChanges(lastCheckIns: Map<Bot, Date | null>, alreadyReported: Set<Bot>, now: Date): BotWatchChanges {
  const changes: BotWatchChanges = { stopped: [], recovered: [] };
  for (const bot of BOTS) {
    const lastCheckIn = lastCheckIns.get(bot);
    if (!lastCheckIn) continue;
    const late = isLate(bot, lastCheckIn, now);
    if (late && !alreadyReported.has(bot)) changes.stopped.push(bot);
    if (!late && alreadyReported.has(bot)) changes.recovered.push(bot);
  }
  return changes;
}

const labels = (bots: Bot[]) => bots.map((bot) => BOT_LABEL[bot]).join(" and ");

export function stoppedEmail(bots: Bot[], lastCheckIns: Map<Bot, Date | null>, botsPage: string) {
  const lines = bots.map((bot) => `- ${BOT_LABEL[bot]}: last checked in ${lastCheckIns.get(bot)!.toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" })} Pacific`);
  const advice = "Open the bot in Grok Bot and check that its routine is on and its last run worked. For the preview runner, check Boris's machine.";
  return { subject: `${labels(bots)} stopped checking in`, body: [...lines, "", advice, "", `Bots page: ${botsPage}`].join("\n") };
}

export function recoveredEmail(bots: Bot[], botsPage: string) {
  return { subject: `${labels(bots)} checking in again`, body: [`${labels(bots)} checked in again. Nothing more to do.`, "", `Bots page: ${botsPage}`].join("\n") };
}
