import "server-only";
import { cache } from "react";
import { monthOf, todayInPacific, type MonthBalance } from "@/lib/settleUp";
import { countBoardsWaiting } from "./boards/store";
import { resolvedFlags } from "./bots/flags";
import { balances } from "./expenses/expenses";
import { leadMatcher, openOfKinds, pastRequests } from "./inbound/requests";
import { unreadMessageCount } from "./mail/threads";
import { flagsOnce, queueOnce, spotChecksOnce, threadsOnce } from "./requestCache";
import { reviewQueueCount } from "./review/queue";
import { runnerStatus } from "./runner/status";

/** The layout's badges and the Today page both read these in one request; React's cache runs each once. */
const queue = queueOnce;
const expenseBalances = cache(balances);
const months = cache(async () => (await expenseBalances()).months);
const flagsOpen = flagsOnce;
const spotChecksOpen = spotChecksOnce;
const founderMail = cache(() => openOfKinds(["request", "founder", "unsorted"]));
const threads = threadsOnce;

export { expenseBalances, threads };

/** A finished month where one founder still owes the other. */
function settleDue(all: MonthBalance[]): MonthBalance[] {
  const thisMonth = monthOf(todayInPacific());
  return all.filter((balance) => balance.owed && balance.month < thisMonth);
}

/** Everything that waits on a founder, most urgent first. */
export async function today() {
  const [flags, inbound, sendQueue, spotChecks, monthRows, threadRows, match, resolved, past, answering] = await Promise.all([
    flagsOpen(),
    founderMail(),
    queue(),
    spotChecksOpen(),
    months(),
    threads(),
    leadMatcher(),
    resolvedFlags(),
    pastRequests(30),
    openOfKinds(["bot"]),
  ]);
  return {
    flags,
    requests: inbound.filter((row) => row.kind === "request"),
    founderEmails: inbound.filter((row) => row.kind === "founder"),
    unsorted: inbound.filter((row) => row.kind === "unsorted"),
    answering,
    queue: sendQueue,
    spotChecks,
    settle: settleDue(monthRows),
    replies: threadRows.filter((thread) => thread.unread > 0),
    match,
    resolved,
    past,
    readAt: Date.now(),
  };
}

/** The tabs' badges. Today counts what a founder has to do, a design or a site to look at among it; Inbox counts what they haven't read. */
export async function navCounts() {
  const [flags, inbound, sendQueue, spotChecks, monthRows, unreadMessages] = await Promise.all([flagsOpen(), founderMail(), queue(), spotChecksOpen(), months(), unreadMessageCount()]);
  const sendable = [...sendQueue.requested, ...sendQueue.followUps, ...sendQueue.firstEmails].filter((item) => item.blockers.length === 0).length;
  const [builds, review, designs] = await Promise.all([runnerStatus(), reviewQueueCount(), countBoardsWaiting()]);
  return {
    today: flags.length + inbound.length + sendable + spotChecks.length + settleDue(monthRows).length + review + designs,
    building: builds.current.length > 0,
    inbox: unreadMessages,
  };
}
