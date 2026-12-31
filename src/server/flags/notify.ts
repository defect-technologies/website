import "server-only";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { claudeState, type ClaudeState } from "@/lib/claudeClaim";
import { FIXER_LABEL, FOUNDER_READS, type Fixer } from "@/lib/flags";
import { db } from "../db/client";
import { activity, flags, type Flag } from "../db/schema";
import { emailReady, sendPlainEmail } from "../editor/linkSender";
import { env } from "../env";
import { notForATest } from "../leads/testMark";
import { deliver } from "../mail/outbox";
import { STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { PACIFIC_MIDNIGHT } from "../outreach/pacificDay";
import type { FlagRow } from "../bots/flags";
import { spentToday } from "../runner/jobs";

const reviewLink = (flag?: Flag) => `${env.siteUrl()}/admin${flag ? `#flag-${flag.id}` : ""}`;

/** The second way out, so that a broken studio inbox can't silence its own alert. */
async function emailThroughResend(recipients: string[], subject: string, body: string, cause: Error) {
  if (!emailReady()) throw cause;
  console.error("[alerts] the studio inbox failed", cause);
  const text = `${body}\n\nSent by the backup mail service because the studio inbox failed: ${cause.message}`;
  const sends = await Promise.allSettled(recipients.map((to) => sendPlainEmail({ to, subject, text })));
  const refused = sends.filter((send) => send.status === "rejected");
  for (const send of refused) console.error("[alerts] the backup mail service failed", send.reason);
  if (refused.length === sends.length) throw cause;
}

export async function emailFounders(subject: string, body: string) {
  const recipients = env.founderEmails();
  if (!recipients.length) throw new Error("ADMIN_EMAILS is empty, so there's nobody to tell.");
  try {
    const to = recipients.join(", ");
    await deliver((from) => ({ from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" }, to, subject, body }), await studioMailboxId());
  } catch (error) {
    await emailThroughResend(recipients, subject, body, error as Error);
  }
}

/** Who acts on the card, as the email and the review queue both say it. */
export function whoActs(flag: Pick<Flag, "needs" | "fixer">): string {
  if (flag.needs === "decision") return "Needs a decision from either of you.";
  if (flag.fixer === "claude") return "Claude can fix this: press Hand to Claude on Today in the admin.";
  return `${FIXER_LABEL[flag.fixer as Fixer]} can fix this.`;
}

/** An urgent card, the moment it opens: what's wrong, what's needed, and where to answer it. */
export async function alertFounders(flag: Flag) {
  const body = [flag.headline, flag.ask, whoActs(flag), `Answer it here: ${reviewLink(flag)}`].filter(Boolean).join("\n\n");
  await emailFounders(`Needs you: ${flag.headline}`, body);
}

const COUNTED: [string, string[], (count: number) => string][] = [
  ["emails answered", ["replied"], (n) => `${n} ${n === 1 ? "email" : "emails"} answered`],
  ["previews built", ["built a preview"], (n) => `${n} ${n === 1 ? "preview" : "previews"} built`],
  ["new clients", ["paid"], (n) => `${n} new ${n === 1 ? "client" : "clients"}`],
  ["launches", ["launched the site"], (n) => `${n} ${n === 1 ? "site" : "sites"} launched`],
];

/** Activity of no business counts too, so it is let through by name: an empty ID is never "not in" a list. */
const countsToday = or(isNull(activity.businessId), notForATest(activity.businessId));

async function todaysCounts(): Promise<string> {
  const rows = await (await db())
    .select({ action: activity.action, count: sql<number>`count(*)::int` })
    .from(activity)
    .where(and(gte(activity.at, PACIFIC_MIDNIGHT), inArray(activity.action, COUNTED.flatMap(([, actions]) => actions)), countsToday))
    .groupBy(activity.action);
  const countOf = (actions: string[]) => rows.filter((row) => actions.includes(row.action)).reduce((sum, row) => sum + row.count, 0);
  const spent = await spentToday();
  const builds = spent > 0 ? ` Builds used about $${spent.toFixed(2)} of Claude at API prices.` : "";
  return `Today: ${COUNTED.map(([, actions, phrase]) => phrase(countOf(actions))).join(", ")}.${builds}`;
}

const line = ({ flag, businessName }: FlagRow) => `- ${flag.headline || flag.whatHappened.split("\n")[0]}${businessName && !flag.headline.includes(businessName) ? ` (${businessName})` : ""}`;

const NOT_WITH_CLAUDE: ClaudeState[] = ["unhanded", "outdated"];

function whoShort(flag: Flag): string {
  if (flag.needs === "decision") return "needs a decision";
  if (flag.fixer !== "claude") return `${FIXER_LABEL[flag.fixer as Fixer]} can fix it`;
  return NOT_WITH_CLAUDE.includes(claudeState(flag)) ? "press Hand to Claude" : "handed to Claude";
}

type WaitingBusiness = { id: string; businessName: string };

/** A business whose card already says the client is waiting is listed once, under that card. */
function withoutCarded(waiting: WaitingBusiness[], open: FlagRow[]): string[] {
  const carded = new Set(open.filter(({ flag }) => FOUNDER_READS.includes(flag.topic)).map(({ flag }) => flag.businessId));
  return waiting.filter(({ id }) => !carded.has(id)).map(({ businessName }) => businessName);
}

function needsYouSection(open: FlagRow[], waiting: string[]): string[] {
  if (open.length === 0) return waiting.length ? [] : ["Nothing needs you today."];
  return ["Needs you", ...open.map((row) => `${line(row)} (${whoShort(row.flag)})`), reviewLink()];
}

function waitingSection(waiting: string[]): string[] {
  return waiting.length ? ["Waiting for your answer", ...waiting.map((name) => `- ${name}`), `${env.siteUrl()}/admin/inbox`] : [];
}

/** The evening email's text, built from the review queue instead of written by a bot. */
export function digestEmail(open: FlagRow[], fyis: FlagRow[], unanswered: WaitingBusiness[], counts: string, now = new Date()) {
  const waiting = withoutCarded(unanswered, open);
  const date = now.toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" });
  const total = open.length + waiting.length;
  const needs = total === 0 ? "nothing needs you" : `${total} ${total === 1 ? "thing needs" : "things need"} you`;
  const sections = [needsYouSection(open, waiting), waitingSection(waiting), fyis.length ? ["For your information", ...fyis.map(line)] : [], [counts]];
  return { subject: `${STUDIO_NAME}, ${date}: ${needs}`, body: sections.filter((section) => section.length).map((section) => section.join("\n")).join("\n\n") };
}

/** Sends the evening email. The FYIs it mentions are closed, since that's all they needed. */
export async function sendDigest(open: FlagRow[], fyis: FlagRow[], waiting: WaitingBusiness[]) {
  const { subject, body } = digestEmail(open, fyis, waiting, await todaysCounts());
  await emailFounders(subject, body);
  if (fyis.length) {
    await (await db())
      .update(flags)
      .set({ status: "closed", note: "Sent in the evening digest.", reviewer: "digest", resolvedAt: new Date() })
      .where(and(eq(flags.status, "open"), inArray(flags.id, fyis.map((row) => row.flag.id))));
  }
  return { needsYou: open.length, waiting: waiting.length, fyis: fyis.length };
}
