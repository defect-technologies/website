import "server-only";
import { cache } from "react";
import { formatCents, monthName, monthOf, todayInPacific, type MonthBalance } from "@/lib/settleUp";
import { boardsToChoose } from "./boards/store";
import type { FlagRow } from "./bots/flags";
import { balances } from "./expenses/expenses";
import { waitsForFounder } from "./inbox";
import { openForFounders } from "./inbound/requests";
import type { QueueItem } from "./outreach/queue";
import { sentToday } from "./outreach/queue";
import { runnerDay } from "./overview";
import { businessesWithWaitingDesigns, pipeline, sitesToCheck, type PipelineRow } from "./pipeline";
import { flagsOnce, queueOnce, spotChecksOnce, threadsOnce } from "./requestCache";
import { runnerStatus } from "./runner/status";
import type { SpotCheckRow } from "./spotChecks";
import { turns } from "./turn";

const expenseBalances = cache(balances);
const months = cache(async () => (await expenseBalances()).months);
const designsToChoose = cache(boardsToChoose);
const waitingTurns = cache(turns);

export { expenseBalances, threadsOnce as threads };

/** The kinds of work that wait for a founder, in the order Today lists them. */
export const LANES = ["designs", "sites", "replies", "questions", "builds", "emails", "ratings", "settle"] as const;
export type Lane = (typeof LANES)[number];

export const isLane = (value: string): value is Lane => (LANES as readonly string[]).includes(value);

const WITH_OWN_PAGE = ["designs", "sites", "replies"] as const;
type ItemLane = Exclude<Lane, (typeof WITH_OWN_PAGE)[number]>;

export const hasOwnPage = (lane: Lane): lane is Exclude<Lane, ItemLane> => (WITH_OWN_PAGE as readonly Lane[]).includes(lane);

/** One thing to do in a lane. Designs, sites and replies have their own pages, so they are not items here. */
export type LaneItem =
  | { kind: "question"; id: string; title: string; flag: FlagRow }
  | { kind: "build"; id: string; title: string; row: PipelineRow }
  | { kind: "email"; id: string; title: string; email: QueueItem; limitReached: boolean }
  | { kind: "rating"; id: string; title: string; check: SpotCheckRow }
  | { kind: "settle"; id: string; title: string; balance: MonthBalance };

/** A finished month where one founder still owes the other. */
function settleDue(all: MonthBalance[]): MonthBalance[] {
  const thisMonth = monthOf(todayInPacific());
  return all.filter((balance) => balance.owed && balance.month < thisMonth);
}

async function questions(): Promise<LaneItem[]> {
  return (await flagsOnce()).map((flag) => ({ kind: "question", id: flag.flag.id, title: flag.businessName ?? "A question from a bot", flag }));
}

/** Builds that stopped and that no bot has asked about: a bot's question about a build is answered in its own lane. */
async function builds(): Promise<LaneItem[]> {
  const stopped = (await pipeline()).rows.filter((row) => ["build_failed", "build_abandoned"].includes(row.place.cause));
  return stopped.map((row) => ({ kind: "build", id: row.business.id, title: row.business.businessName, row }));
}

/**
 * Emails that do not go out by themselves: one that something stops, one to a business whose site nobody could
 * approve, and every email while auto-send is off. An approved site's email is no task while auto-send is on.
 */
async function emails(): Promise<LaneItem[]> {
  const [{ rows }, queue] = await Promise.all([pipeline(), queueOnce()]);
  const waiting = new Set(rows.filter((row) => ["send_blocked", "send_manual", "emailed_follow_up_due"].includes(row.place.cause)).map((row) => row.business.id));
  const firsts = [...queue.requested, ...queue.firstEmails].filter((item) => waiting.has(item.business.id));
  const followUps = queue.settings.autoSend ? [] : queue.followUps.filter((item) => waiting.has(item.business.id));
  const coldLimitReached = queue.sentToday >= queue.settings.dailyLimit;
  return [...firsts, ...followUps].map((email) => ({ kind: "email", id: `${email.kind}-${email.business.id}`, title: email.business.businessName, email, limitReached: coldLimitReached && email.kind !== "requested" }));
}

async function ratings(): Promise<LaneItem[]> {
  return (await spotChecksOnce()).map((check) => ({ kind: "rating", id: check.check.id, title: check.businessName, check }));
}

async function settlements(): Promise<LaneItem[]> {
  return settleDue(await months()).map((balance) => ({ kind: "settle", id: balance.month, title: monthName(balance.month), balance }));
}

const ITEMS: Record<ItemLane, () => Promise<LaneItem[]>> = { questions, builds, emails, ratings, settle: settlements };

/** What waits in a lane, the first to take first. Empty for the lanes that have their own pages. */
export async function laneItems(lane: Lane): Promise<LaneItem[]> {
  return hasOwnPage(lane) ? [] : ITEMS[lane]();
}

export type TodayRow = { lane: Lane; label: string; count: number; unit: string; href: string };

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);

const lanePath = (lane: Lane) => `/admin/today/${lane}`;

async function designRow(): Promise<TodayRow | null> {
  const boards = await designsToChoose();
  return boards.length ? { lane: "designs", label: "Choose designs", count: boards.length, unit: plural(boards.length, "business", "businesses"), href: `/admin/designs/${boards[0].id}` } : null;
}

async function siteRow(): Promise<TodayRow | null> {
  const [turns, toCheck] = await Promise.all([waitingTurns(), sitesToCheck()]);
  const sites = turns.filter((turn) => turn.kind !== "design" && toCheck.includes(turn.id));
  return sites.length ? { lane: "sites", label: "Check sites", count: sites.length, unit: plural(sites.length, "site", "sites"), href: sites[0].href } : null;
}

async function replyRow(): Promise<TodayRow | null> {
  const count = (await pipeline()).rows.filter((row) => row.place.cause === "yours_to_answer").length;
  return count ? { lane: "replies", label: "Answer owners", count, unit: plural(count, "owner", "owners"), href: "/admin/inbox" } : null;
}

const LANE_WORDS: Record<ItemLane, { label: string; one: string; many: string }> = {
  questions: { label: "Answer the bots", one: "question", many: "questions" },
  builds: { label: "Fix builds", one: "build", many: "builds" },
  emails: { label: "Send emails", one: "email", many: "emails" },
  ratings: { label: "Rate sites", one: "site", many: "sites" },
  settle: { label: "Settle up", one: "month", many: "months" },
};

/** A month to settle is named with its amount, which says more than a count of one. */
function settleRow(items: LaneItem[]): TodayRow | null {
  const [first] = items;
  if (!first || first.kind !== "settle") return null;
  const one = items.length === 1 && first.balance.owed;
  return { lane: "settle", label: one ? `Settle ${monthName(first.balance.month).split(" ")[0]}` : "Settle up", count: items.length, unit: one ? formatCents(one.amountCents) : plural(items.length, "month", "months"), href: lanePath("settle") };
}

async function itemRow(lane: ItemLane): Promise<TodayRow | null> {
  const items = await ITEMS[lane]();
  if (!items.length) return null;
  if (lane === "settle") return settleRow(items);
  const words = LANE_WORDS[lane];
  return { lane, label: words.label, count: items.length, unit: plural(items.length, words.one, words.many), href: lanePath(lane) };
}

async function readRows(): Promise<TodayRow[]> {
  const rows = await Promise.all([designRow(), siteRow(), replyRow(), itemRow("questions"), itemRow("builds"), itemRow("emails"), itemRow("ratings"), itemRow("settle")]);
  return rows.filter((row): row is TodayRow => row !== null);
}

/** Read once per request: the layout's badge and the Today page share it. */
const rowsOnce = cache(readRows);

/** Everything that waits for a founder as a short list, and what the machine did today. */
export async function today() {
  const [rows, day, sent, queue, waiting] = await Promise.all([rowsOnce(), runnerDay(), sentToday(), queueOnce(), businessesWithWaitingDesigns()]);
  // The runner draws no new design while as many wait as a founder allows, so nothing new starts until some are chosen.
  const machineWaits = day.settings.designBoards && waiting >= day.settings.mostDesignsWaiting;
  return { rows, machineWaits, built: day.built, buildCap: day.settings.dailyCap, sent, sendLimit: queue.settings.dailyLimit, readAt: Date.now() };
}

/** People who wait for a founder's answer: someone who wrote to us, and a business whose emails a founder took over. */
export async function inboxWaiting(): Promise<number> {
  const [requests, { rows }, conversations] = await Promise.all([openForFounders(), pipeline(), threadsOnce()]);
  const listed = new Set(conversations.map((thread) => thread.business.id));
  return requests.length + rows.filter((row) => listed.has(row.business.id) && waitsForFounder(row)).length;
}

/** The tabs' badges. Today counts what a founder has to do; Inbox counts who waits for their answer. */
export async function navCounts() {
  const [rows, inbox, builds] = await Promise.all([rowsOnce(), inboxWaiting(), runnerStatus()]);
  // Inbox has its own badge for who waits, so Today does not count them again.
  return { today: rows.filter((row) => row.lane !== "replies").reduce((total, row) => total + row.count, 0), inbox, building: builds.current.length > 0 };
}
