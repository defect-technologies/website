import "server-only";
import { PREVIEW_ALIAS_DOMAIN } from "@/lib/previewHosts";
import { and, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { record } from "../activity";
import { db } from "../db/client";
import { messages, type BotKey, type Business, type Message } from "../db/schema";
import { updateBusiness } from "../leads/businesses";
import { deliver } from "../mail/outbox";
import type { OutgoingEmail } from "../mail/mime";
import { teamSignOffAt, withTeamSignatureHtml } from "../mail/teamSignature";
import { withSalesFinePrint } from "../outreach/finePrint";
import { outreachSettings } from "../settings";
import type { Mailbox } from "../db/schema";
import { STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { replySubject, unwrapLinks, withoutSubjectLine } from "@/lib/emailLinks";
import { closeFlagsOn } from "./flags";
import { actorOf, BotError } from "./http";
import { ownedLead } from "./leads";
import { accountOwnerOf } from "./ownerApproval";

export const ReplyBody = z.object({ body: z.string().trim().min(1).max(10_000) });

/** A preview's own address, which skips /p/<code> and so the check that the preview still answers. */
const RAW_PREVIEW = new RegExp(`https?://[a-z0-9-]+\\.(?:vercel\\.app|${PREVIEW_ALIAS_DOMAIN.replaceAll(".", "\\.")})\\S*`, "i");

export function checkBody(body: string) {
  if (RAW_PREVIEW.test(body)) throw new BotError(422, "The email links a preview's own address. Use the previewLink or siteUrl from the admin API instead.");
  if (/urldefense\.(?:com|proofpoint\.com)/i.test(body)) throw new BotError(422, "The email has a urldefense link copied from another email. Use links from the admin API.");
}

/** The lead's latest message from them in a thread (in this inbox, when one is given), or our latest if they haven't written. */
async function threadToAnswer(lead: Business, mailboxId: string | null = null): Promise<Message> {
  const database = await db();
  const inThread = and(eq(messages.businessId, lead.id), isNotNull(messages.threadId), mailboxId ? eq(messages.mailboxId, mailboxId) : undefined);
  const [inbound] = await database.select().from(messages).where(and(inThread, eq(messages.direction, "in"))).orderBy(desc(messages.at)).limit(1);
  if (inbound) return inbound;
  const [latest] = await database.select().from(messages).where(inThread).orderBy(desc(messages.at)).limit(1);
  if (latest) return latest;
  if (mailboxId) return threadToAnswer(lead);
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
    .where(and(eq(messages.businessId, lead.id), isNotNull(messages.threadId), involvesAddress))
    .orderBy(desc(messages.at))
    .limit(1);
  return latest ?? null;
}

function recipientOf(message: Message, lead: Business): string {
  if (message.direction === "in") return message.fromAddress;
  return message.toAddress || lead.ownerEmail || lead.email;
}

type Addressed = { to: string; answering: Message };

async function inThread(lead: Business, mailboxId: string | null = null): Promise<Addressed> {
  const answering = await threadToAnswer(lead, mailboxId);
  return { to: recipientOf(answering, lead), answering };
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

/** A prospect's reply stays in the cold inbox's thread; a business that asked us has no cold inbox. */
const toProspect = (lead: Business) => inThread(lead, lead.source === "request" ? null : lead.mailboxId);

/** HTML with the graphic signature when the body ends with the team's sign-off; plain text alone otherwise. */
export function htmlFor(body: string): string | undefined {
  return teamSignOffAt(body.trimEnd().split("\n")) === -1 ? undefined : withTeamSignatureHtml(body);
}

type Reply = { to: string; subject: string; body: string; answering: Message };
type Sender = { mailboxId: string | null; compose: (from: Mailbox | null, reply: Reply) => OutgoingEmail };

function threaded(from: Mailbox | null, name: string, reply: Reply): OutgoingEmail {
  const { to, subject, body, answering } = reply;
  return { from: { name, email: from?.email ?? "outbox@dev.localhost" }, to, subject, body, threadId: answering.threadId, inReplyTo: answering.headerMessageId || null };
}

/** Clients hear from hello@defect.tech as the team. */
async function studioSender(): Promise<Sender> {
  return { mailboxId: await studioMailboxId(), compose: (from, reply) => ({ ...threaded(from, STUDIO_NAME, reply), html: htmlFor(reply.body) }) };
}

/** Prospects hear from the cold inbox their thread is on, as the founder, in plain text like the cold email. A business that asked us hears from hello@ as the team. */
async function outreachSender(lead: Business, answering: Message): Promise<Sender> {
  if (lead.source === "request") return studioSender();
  const mailboxId = answering.mailboxId ?? lead.mailboxId;
  // Never let a prospect's reply fall back to hello@defect.tech, which only clients hear from.
  if (!mailboxId) throw new BotError(409, "This prospect's thread isn't on a cold inbox the admin knows. Reply with the Gmail tool this once and flag it.");
  const { senderName } = await outreachSettings();
  return { mailboxId, compose: (from, reply) => threaded(from, senderName, reply) };
}

const SENDERS: Record<string, (lead: Business, answering: Message) => Promise<Sender>> = {
  onboarding: studioSender,
  client_care: studioSender,
  outreach: outreachSender,
};

/**
 * POST /leads/:id/reply: sends the bot's reply in the lead's own thread. Links come out
 * unwrapped and the subject gets a single "Re:", whatever the bot pasted.
 */
export async function replyToLead(key: BotKey, id: string, input: z.infer<typeof ReplyBody>) {
  const senderFor = SENDERS[key.bot];
  if (!senderFor) throw new BotError(403, "Only Outreach, Onboarding and Client care send email.");
  const lead = await ownedLead(key, id);
  if (lead.founderAnswers) throw new BotError(409, "A founder answers this business themselves, so send it nothing. Leave a note on the lead if you have something for them.");
  const { text, unwrapped } = unwrapLinks(withoutSubjectLine(input.body));
  checkBody(text);
  const finePrinted = withSalesFinePrint(lead, text, await outreachSettings());
  if (!finePrinted.ok) throw new BotError(409, finePrinted.error);
  const body = finePrinted.body;
  const { to, answering } = await (key.bot === "outreach" ? toProspect(lead) : toClient(lead));
  const subject = replySubject(answering.subject);
  const sender = await senderFor(lead, answering);
  const delivery = await deliver((from) => sender.compose(from, { to, subject, body, answering }), sender.mailboxId);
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
