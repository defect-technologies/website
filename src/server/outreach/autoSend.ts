import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { record } from "../activity";
import type { Founder } from "../auth/session";
import { db } from "../db/client";
import { activity, messages, previewReviews } from "../db/schema";
import { askFounder, cardName } from "../mail/founderCards";
import { connectedMailboxes } from "../mail/outbox";
import { BOT_READ_FRESH_MS, syncMailIfStale } from "../mail/sync";
import { tooManyBounces } from "./bounces";
import { outreachSettings } from "../settings";
import { outreachQueue, type QueueItem } from "./queue";
import { sendOutreach } from "./send";

/** Who the activity log and each message's sentBy name for an email the admin sent on its own. */
export const AUTO_SENDER_EMAIL = "auto-send";

/** Owners read cold email at work: weekdays, 9 AM to 4 PM in Los Angeles. */
const SEND_DAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);
const FIRST_HOUR = 9;
const LAST_HOUR = 16;
/** At most one email this often, so a day's emails spread out the way one person sends them. */
const MINUTES_BETWEEN = 20;
const ATTEMPTS_PER_RUN = 3;
const FAILED = "could not send";
/** A lead that failed is passed over for a day, and after this many failures in a week a founder hears of it. */
const FAILURES_BEFORE_CARD = 3;
const HOUR = 60 * 60 * 1000;

export type AutoSendOutcome = { sent: string } | { skipped: string } | { failed: string };

function pacificClock(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return { weekday: part("weekday"), hour: Number(part("hour")) };
}

export function withinSendingHours(now: Date): boolean {
  const { weekday, hour } = pacificClock(now);
  return SEND_DAYS.has(weekday) && hour >= FIRST_HOUR && hour < LAST_HOUR;
}

async function minutesSinceLastSend(now: Date): Promise<number> {
  const [row] = await (await db())
    .select({ at: sql<Date | null>`max(${messages.at})` })
    .from(messages)
    .where(and(eq(messages.direction, "out"), inArray(messages.kind, ["first", "follow_up", "requested"])));
  if (!row?.at) return Number.POSITIVE_INFINITY;
  return (now.getTime() - new Date(row.at).getTime()) / 60_000;
}

/** The preview each business has that a founder or designer approved on Review. */
async function approvedPreviews(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await (await db())
    .select({ businessId: previewReviews.businessId, previewUrl: previewReviews.previewUrl })
    .from(previewReviews)
    .where(and(eq(previewReviews.verdict, "approved"), inArray(previewReviews.businessId, ids)));
  return new Set(rows.map((row) => `${row.businessId} ${row.previewUrl}`));
}

const isApproved = (approved: Set<string>) => (item: QueueItem) => approved.has(`${item.business.id} ${item.business.previewUrl}`);
const isReady = (item: QueueItem) => item.blockers.length === 0;

/** Of these businesses, the ones that have written to us: none of them gets the cold opener by itself. */
async function alreadyWroteToUs(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await (await db())
    .select({ businessId: messages.businessId })
    .from(messages)
    .where(and(eq(messages.kind, "inbound"), inArray(messages.businessId, ids)));
  return new Set(rows.map((row) => row.businessId));
}

/** A business a founder answers themselves gets no follow-up by itself. */
export const sendsByItself = (followUp: QueueItem, autoSend: boolean) => autoSend && !followUp.business.founderAnswers;

/**
 * What goes out next: a business that asked us first, then follow-ups, then first emails. A preview's first email waits
 * for its approval on Review, because nobody else looks at it before the owner does. A follow-up repeats an email that
 * already went out, so it needs none.
 */
export async function nextEmails(): Promise<QueueItem[]> {
  const queue = await outreachQueue();
  const unsent = [...queue.requested, ...queue.firstEmails];
  const approved = isApproved(await approvedPreviews(unsent.map((item) => item.business.id)));
  const wrote = await alreadyWroteToUs(queue.firstEmails.map((item) => item.business.id));
  const coldRoomLeft = queue.sentToday < queue.settings.dailyLimit;
  const followUps = queue.followUps.filter((item) => sendsByItself(item, true));
  const firsts = queue.firstEmails.filter((item) => approved(item) && !wrote.has(item.business.id));
  const cold = coldRoomLeft ? [...followUps, ...firsts] : [];
  return [...queue.requested.filter(approved), ...cold].filter(isReady);
}

/** When each business's sends failed in the last week, newest first. */
async function recentFailures(now: Date): Promise<Map<string, number[]>> {
  const rows = await (await db())
    .select({ businessId: activity.businessId, at: activity.at })
    .from(activity)
    .where(and(eq(activity.actor, AUTO_SENDER_EMAIL), eq(activity.action, FAILED), gte(activity.at, new Date(now.getTime() - 7 * 24 * HOUR))));
  const failures = new Map<string, number[]>();
  for (const { businessId, at } of rows) {
    if (businessId) failures.set(businessId, [...(failures.get(businessId) ?? []), at.getTime()]);
  }
  return failures;
}

const failedToday = (failures: Map<string, number[]>, now: Date) => (item: QueueItem) => (failures.get(item.business.id) ?? []).some((at) => now.getTime() - at < 24 * HOUR);

async function noteFailure({ business }: QueueItem, error: string, earlier: number) {
  await record(AUTO_SENDER_EMAIL, FAILED, { businessId: business.id, detail: error });
  if (earlier + 1 < FAILURES_BEFORE_CARD) return;
  await askFounder(business, {
    headline: `An email to ${cardName(business)} keeps failing`,
    ask: "See why on their page, then fix it or pass on the business.",
    details: error,
    topic: "email-quality",
    urgent: false,
  });
}

async function whyNotNow(now: Date): Promise<string | null> {
  if (!withinSendingHours(now)) return "Outside weekday sending hours in Los Angeles.";
  if ((await minutesSinceLastSend(now)) < MINUTES_BETWEEN) return `The last email went out less than ${MINUTES_BETWEEN} minutes ago.`;
  // A reply or a bounce that arrived since the last sync changes what may go out.
  await syncMailIfStale(BOT_READ_FRESH_MS);
  if ((await connectedMailboxes()).some((mailbox) => mailbox.lastError)) return "An inbox can't be read, so automatic sending waits.";
  if (await tooManyBounces(now)) return "Automatic sending is paused: too many first emails bounced.";
  return null;
}

/**
 * Sends the next due email when Settings > Automation has automatic sending on. Vercel Cron calls it every few minutes; each
 * call sends one email at most. An email that fails is logged and the next one is tried, so one bad lead can't hold
 * the queue. A run in which every try failed says so, because then the fault is likely ours and not a lead's.
 */
export async function sendNextApprovedEmail(now = new Date()): Promise<AutoSendOutcome> {
  const settings = await outreachSettings();
  if (!settings.autoSend) return { skipped: "Automatic sending is off in Settings > Automation." };
  const notNow = await whyNotNow(now);
  if (notNow) return { skipped: notNow };
  const sender: Founder = { email: AUTO_SENDER_EMAIL, name: settings.senderName };
  const failures = await recentFailures(now);
  const passedOver = failedToday(failures, now);
  const due = (await nextEmails()).filter((item) => !passedOver(item));
  const tried = due.slice(0, ATTEMPTS_PER_RUN);
  for (const item of tried) {
    const result = await sendOutreach(item.kind, item.business.id, sender);
    if (result.ok) return { sent: `${item.kind} to ${item.business.businessName}` };
    await noteFailure(item, result.error, failures.get(item.business.id)?.length ?? 0);
  }
  if (tried.length === ATTEMPTS_PER_RUN) return { failed: `${ATTEMPTS_PER_RUN} emails in a row could not be sent.` };
  return { skipped: "Nothing is due." };
}
