import "server-only";
import { and, count, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { linksAsPlainText } from "@/lib/emailMarkup";
import { REGULAR_MONTHLY_PRICE } from "@/lib/emailTemplate";
import { SENT_FROM_GMAIL } from "@/lib/senders";
import { isClient } from "@/lib/stages";
import type { Bot } from "@/lib/bots";
import { db } from "../db/client";
import { inboundRequests, messages, type BotKey, type Business } from "../db/schema";
import { claimLease, releaseLease } from "../lease";
import { SendOutcomeUnknown } from "../mail/gmail";
import { raiseFlag } from "./flags";
import { actorOf, BotError } from "./http";

/** Longer than the half hour between mail syncs, so an unconfirmed send is on record before the next try. */
const UNCONFIRMED_LEASE_MS = 35 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const DAILY = { prospect: 4, client: 10, bot: 60, sender: 3 };
const MOST_UNANSWERED = 3;

/**
 * One reply at a time under this name, so the limits hold when two posts arrive together. A send nobody confirmed
 * keeps the name taken, so the same email is not sent twice.
 */
export async function oneReplyAtATime<T>(name: string, work: () => Promise<T>): Promise<T> {
  const key = `reply.${name}`;
  if (!(await claimLease(key, UNCONFIRMED_LEASE_MS))) throw new BotError(409, "A reply to this lead is being sent.");
  const release = () => releaseLease(key).catch((error) => console.error("[bot api] releasing a reply lease", error));
  try {
    const result = await work();
    await release();
    return result;
  } catch (error) {
    if (error instanceof SendOutcomeUnknown) throw new BotError(502, "It may have gone out. Don't send it again; check the lead in an hour.");
    await release();
    throw error;
  }
}

const QUOTED_PRICE = /\$\s?([\d,]+)(?:\.\d{2})?\s*(?:a|per|each|every|\/)\s*(month|mo|year|yr)\b/gi;

/** A prospect may only be quoted their own price. A client's change confirmations quote the client's prices. */
export function checkPrices(lead: Business, body: string) {
  if (isClient(lead)) return;
  const arm = lead.priceArm ?? REGULAR_MONTHLY_PRICE;
  const monthly = [...new Set([arm, REGULAR_MONTHLY_PRICE])];
  for (const [quoted, amount, period] of body.matchAll(QUOTED_PRICE)) {
    const allowed = period.toLowerCase().startsWith("y") ? monthly.map((price) => price * 12) : monthly;
    if (!allowed.includes(Number(amount.replaceAll(",", "")))) {
      throw new BotError(422, `This email says "${quoted}". This lead's price is $${arm} a month or $${arm * 12} a year. Fix the price, or flag it for a founder.`);
    }
  }
}

const lastDay = () => new Date(Date.now() - DAY_MS);

const sentToLead = (key: BotKey, lead: Business) => and(eq(messages.businessId, lead.id), eq(messages.direction, "out"), eq(messages.sentBy, actorOf(key)));

/** As the email reads once sent, which is how the Sent folder hands it back. */
const comparable = (body: string) => linksAsPlainText(body).replace(/\s+/g, " ").trim().toLowerCase();

/** Also looks at mail found in Sent: a send nobody confirmed is on record only there. */
export async function checkDuplicate(key: BotKey, lead: Business, body: string) {
  const byThisBotOrFromSent = inArray(messages.sentBy, [actorOf(key), SENT_FROM_GMAIL]);
  const recent = await (await db())
    .select({ body: messages.body })
    .from(messages)
    .where(and(eq(messages.businessId, lead.id), eq(messages.direction, "out"), byThisBotOrFromSent, gt(messages.at, lastDay())));
  if (recent.some((sent) => comparable(sent.body) === comparable(body))) throw new BotError(409, "You already sent this.");
}

async function countMessages(condition: ReturnType<typeof and>): Promise<number> {
  const [row] = await (await db()).select({ total: count() }).from(messages).where(condition);
  return row.total;
}

async function inboundAnswers(condition: ReturnType<typeof and>): Promise<number> {
  const [row] = await (await db()).select({ total: count() }).from(inboundRequests).where(and(gt(inboundRequests.repliedAt, lastDay()), condition));
  return row.total;
}

/** Everything this bot sent in a day, to leads and to people who are not one yet. */
async function sentByBot(key: BotKey): Promise<number> {
  const toLeads = await countMessages(and(eq(messages.direction, "out"), eq(messages.sentBy, actorOf(key)), gt(messages.at, lastDay())));
  return toLeads + (await inboundAnswers(eq(inboundRequests.repliedBy, actorOf(key))));
}

/** Emails since a person there last wrote, or ever when nobody has. */
async function unanswered(key: BotKey, lead: Business): Promise<number> {
  const theirLatest = (await db())
    .select({ at: sql`max(${messages.at})` })
    .from(messages)
    .where(and(eq(messages.businessId, lead.id), eq(messages.direction, "in"), ne(messages.kind, "automatic")));
  return countMessages(and(sentToLead(key, lead), sql`${messages.at} > coalesce((${theirLatest}), '-infinity')`));
}

async function overLeadLimit(key: BotKey, lead: Business): Promise<boolean> {
  const today = await countMessages(and(sentToLead(key, lead), gt(messages.at, lastDay())));
  if (isClient(lead)) return today >= DAILY.client;
  return today >= DAILY.prospect || (await unanswered(key, lead)) >= MOST_UNANSWERED;
}

type CappedAt = { leadId: string | null; name: string };

async function refuseAtLimit(key: BotKey, { leadId, name }: CappedAt): Promise<never> {
  await raiseFlag(key.bot as Bot, leadId, {
    headline: `${name} reached the daily email limit`.slice(0, 80),
    needs: "decision",
    ask: "A bot wanted to send more. Should someone look?",
    options: ["I'll answer them", "Nothing to send"],
    fixer: "either",
    topic: "email-quality",
    urgent: false,
    details: `The admin refused another email to ${name}.`,
  });
  throw new BotError(429, "You reached the email limit for now. Send nothing more here; the founders have a card.");
}

export async function checkCaps(key: BotKey, lead: Business) {
  if ((await overLeadLimit(key, lead)) || (await sentByBot(key)) >= DAILY.bot) await refuseAtLimit(key, { leadId: lead.id, name: lead.businessName });
}

export async function checkInboundCaps(key: BotKey, sender: string) {
  const toSender = await inboundAnswers(and(sql`lower(${inboundRequests.email}) = ${sender.toLowerCase()}`, sql`${inboundRequests.repliedBy} like 'bot:%'`));
  if (toSender >= DAILY.sender || (await sentByBot(key)) >= DAILY.bot) await refuseAtLimit(key, { leadId: null, name: sender });
}
