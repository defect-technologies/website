import "server-only";
import { PREVIEW_ALIAS_DOMAIN } from "@/lib/previewHosts";
import { and, desc, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { STUDIO_NAME } from "@/lib/senders";
import { isClient } from "@/lib/stages";
import { z } from "zod";
import { record } from "../activity";
import { db } from "../db/client";
import { messages, type BotKey, type Business, type Message } from "../db/schema";
import { blockedContacts, updateBusiness } from "../leads/businesses";
import { isBlocked } from "../leads/contactKeys";
import { connectedMailboxes, deliverExactly } from "../mail/outbox";
import { answerAddress, answerRoute } from "../mail/route";
import type { OutgoingEmail } from "../mail/mime";
import { teamSignOffAt, withTeamSignatureHtml } from "../mail/teamSignature";
import { withSalesFinePrint } from "../outreach/finePrint";
import { outreachSettings } from "../settings";
import type { Mailbox } from "../db/schema";
import { replySubject, unwrapLinks, withoutSubjectLine } from "@/lib/emailLinks";
import { closeFlagsOn, hasOpenFlagOn } from "./flags";
import { actorOf, BotError } from "./http";
import { ownedLead } from "./leads";
import { accountOwnerOf } from "./ownerApproval";
import { checkCaps, checkDuplicate, checkPrices, oneReplyAtATime } from "./replyLimits";
import { checkLinks } from "./replyLinks";
import { refuseTestMail } from "../leads/testMark";

export const ReplyBody = z.object({ body: z.string().trim().min(1).max(10_000) });

/** A preview's own address, which skips /p/<code> and so the check that the preview still answers. */
const RAW_PREVIEW = new RegExp(`https?://[a-z0-9-]+\\.(?:vercel\\.app|${PREVIEW_ALIAS_DOMAIN.replaceAll(".", "\\.")})\\S*`, "i");

export function checkBody(body: string) {
  if (RAW_PREVIEW.test(body)) throw new BotError(422, "The email links a preview's own address. Use the previewLink or siteUrl from the admin API instead.");
  if (/urldefense\.(?:com|proofpoint\.com)/i.test(body)) throw new BotError(422, "The email has a urldefense link copied from another email. Use links from the admin API.");
}

/** A bounce or an auto-reply is nothing to answer. */
const byAPerson = ne(messages.kind, "automatic");

/** The lead's latest message from them in a thread, or our latest if they haven't written. */
async function threadToAnswer(lead: Business): Promise<Message> {
  const database = await db();
  const inThread = and(eq(messages.businessId, lead.id), isNotNull(messages.threadId), byAPerson);
  const [inbound] = await database.select().from(messages).where(and(inThread, eq(messages.direction, "in"))).orderBy(desc(messages.at)).limit(1);
  if (inbound) return inbound;
  const [latest] = await database.select().from(messages).where(inThread).orderBy(desc(messages.at)).limit(1);
  if (latest) return latest;
  throw new BotError(409, "This lead has no email thread to reply to yet.");
}

async function latestThreadWith(lead: Business, address: string): Promise<Message | null> {
  const involvesAddress = or(
    and(eq(messages.direction, "in"), sql`lower(${messages.fromAddress}) = ${address}`),
    and(eq(messages.direction, "out"), sql`lower(${messages.toAddress}) = ${address}`),
  );
  const [latest] = await (await db())
    .select()
    .from(messages)
    .where(and(eq(messages.businessId, lead.id), isNotNull(messages.threadId), byAPerson, involvesAddress))
    .orderBy(desc(messages.at))
    .limit(1);
  return latest ?? null;
}

type Addressed = { to: string; answering: Message };

async function inThread(lead: Business): Promise<Addressed> {
  const answering = await threadToAnswer(lead);
  return { to: answerAddress({ email: lead.ownerEmail || lead.email }, answering), answering };
}

/**
 * Once a client has an account, the Onboarding and Client care bots write to its owner, whose address can
 * differ from the one we cold-emailed: in the latest thread with them, else in the lead's latest thread.
 */
async function toClient(lead: Business): Promise<Addressed> {
  const owner = await accountOwnerOf(lead);
  if (!owner) return inThread(lead);
  return { to: owner, answering: (await latestThreadWith(lead, owner)) ?? (await threadToAnswer(lead)) };
}

/** HTML with the graphic signature when the body ends with the team's sign-off; plain text alone otherwise. */
export function htmlFor(body: string): string | undefined {
  return teamSignOffAt(body.trimEnd().split("\n")) === -1 ? undefined : withTeamSignatureHtml(body);
}

type Reply = { to: string; subject: string; body: string };
type Route = ReturnType<typeof answerRoute<Mailbox>>;

function outgoing(route: Route, { to, subject, body }: Reply): (from: Mailbox | null) => OutgoingEmail {
  const studio = route.asStudio;
  return (from) => ({
    from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" },
    to,
    subject,
    body,
    threadId: route.threadId,
    inReplyTo: route.inReplyTo,
    ...(studio ? { html: htmlFor(body) } : {}),
  });
}

/**
 * Clients and businesses that asked us hear from hello@ as the team. A prospect hears back from the inbox that got
 * their message, and never from another one.
 */
async function routeFor(lead: Business, answering: Message): Promise<Route> {
  const route = answerRoute(lead, answering, await connectedMailboxes());
  if (!route.mailbox && !route.asStudio) throw new BotError(409, "This prospect's thread isn't on a cold inbox the admin knows. Flag it for a founder.");
  return route;
}

const ADDRESSERS: Record<string, (lead: Business) => Promise<Addressed>> = {
  onboarding: toClient,
  client_care: toClient,
  outreach: inThread,
};

async function refuseUnreachable(lead: Business, to: string) {
  if (!isClient(lead) && isBlocked(await blockedContacts(), { email: to })) throw new BotError(409, "That address opted out. Send it nothing.");
  if (lead.bouncedEmail && to.toLowerCase() === lead.bouncedEmail) throw new BotError(409, "That address bounced, so nothing reaches it. Flag it for a founder.");
}

/** A prospect who may have asked us to stop hears nothing until a founder has read their email. */
async function refuseIfTheyMayWantUsToStop(lead: Business) {
  if (isClient(lead) || !(await hasOpenFlagOn(lead.id, "stop-request"))) return;
  throw new BotError(409, "They may have asked us to stop, and a founder reads their email first. Send nothing, and don't flag it.");
}

type Checked = { lead: Business; body: string; to: string; answering: Message; unwrapped: number };

/** The part that holds the lead's reply lease: every check that counts earlier sends, then the send and its record. */
async function sendLocked(key: BotKey, { lead, body, to, answering, unwrapped }: Checked) {
  await checkLinks(body, { lead, to });
  checkPrices(lead, body);
  await checkDuplicate(key, lead, body);
  await checkCaps(key, lead);
  const subject = replySubject(answering.subject);
  const route = await routeFor(lead, answering);
  const delivery = await deliverExactly(outgoing(route, { to, subject, body }), route.mailbox);
  await (await db()).insert(messages).values({
    businessId: lead.id,
    mailboxId: delivery.mailbox?.id ?? null,
    direction: "out",
    kind: "reply",
    gmailId: delivery.gmailId,
    threadId: delivery.threadId,
    headerMessageId: delivery.headerMessageId,
    fromAddress: delivery.email.from.email,
    toAddress: to,
    subject,
    body,
    sentBy: actorOf(key),
  });
  await updateBusiness(lead.id, { lastContactAt: new Date() });
  await closeFlagsOn(lead.id, ["client-waiting"], "Closed itself: the client got a reply.", actorOf(key));
  await record(actorOf(key), "replied", { businessId: lead.id, detail: `${subject} → ${to}${unwrapped ? ` (unwrapped ${unwrapped} link${unwrapped === 1 ? "" : "s"})` : ""}` });
  return { ok: true, to, subject, unwrappedLinks: unwrapped };
}

/**
 * POST /leads/:id/reply: sends the bot's reply in the lead's own thread. Links come out
 * unwrapped and the subject gets a single "Re:", whatever the bot pasted.
 */
export async function replyToLead(key: BotKey, id: string, input: z.infer<typeof ReplyBody>) {
  const addressTo = ADDRESSERS[key.bot];
  if (!addressTo) throw new BotError(403, "Only Outreach, Onboarding and Client care send email.");
  const lead = await ownedLead(key, id);
  refuseTestMail(lead);
  if (lead.founderAnswers) throw new BotError(409, "A founder answers this business themselves, so send it nothing. Leave a note on the lead if you have something for them.");
  await refuseIfTheyMayWantUsToStop(lead);
  const { text, unwrapped } = unwrapLinks(withoutSubjectLine(input.body));
  checkBody(text);
  const finePrinted = withSalesFinePrint(lead, text, await outreachSettings());
  if (!finePrinted.ok) throw new BotError(409, finePrinted.error);
  const { to, answering } = await addressTo(lead);
  await refuseUnreachable(lead, to);
  return oneReplyAtATime(lead.id, () => sendLocked(key, { lead, body: finePrinted.body, to, answering, unwrapped }));
}
