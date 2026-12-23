import "server-only";
import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { isAutoReply } from "@/lib/autoReply";
import { isAutomaticMail } from "@/lib/inbound";
import { db } from "../db/client";
import { messages, type Business, type Message } from "../db/schema";
import { syncMailIfStale } from "../mail/sync";
import { clientSite } from "../sites/clientSites";
import { BotError } from "./http";

/** The client's account owner: the site's owner as it is now, which a change of owner leaves newer than the lead's. */
export async function accountOwnerOf(lead: Pick<Business, "slug" | "ownerEmail">): Promise<string> {
  return ((await clientSite(lead.slug))?.ownerEmail || lead.ownerEmail).trim().toLowerCase();
}

/** The person who approves changes, who is also the one our client emails go to. */
export async function ownerOf(lead: Pick<Business, "slug" | "ownerEmail" | "email">): Promise<string> {
  return (await accountOwnerOf(lead)) || lead.email;
}

/** Matches the address as a whole in a To header, which can hold more than one. */
const addressedTo = (address: string) => sql`lower(${messages.toAddress}) ~ ${`(^|[ ,<])${address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[ ,>])`}`;

async function firstEmailAfter(businessId: string, owner: string, after: Date): Promise<Message | null> {
  const [row] = await (await db())
    .select()
    .from(messages)
    .where(and(eq(messages.businessId, businessId), eq(messages.direction, "out"), addressedTo(owner), gt(messages.at, after)))
    .orderBy(asc(messages.at))
    .limit(1);
  return row ?? null;
}

const writtenByAPerson = (message: Message) => !isAutomaticMail({ from: message.fromAddress, subject: message.subject }) && !isAutoReply(message.subject);

async function latestReplyAfter(businessId: string, owner: string, after: Date): Promise<Message | null> {
  const rows = await (await db())
    .select()
    .from(messages)
    .where(and(eq(messages.businessId, businessId), eq(messages.direction, "in"), ne(messages.kind, "automatic"), ne(messages.senderCheck, "unverified"), sql`lower(${messages.fromAddress}) = ${owner}`, gt(messages.at, after)))
    .orderBy(desc(messages.at));
  return rows.find(writtenByAPerson) ?? null;
}

async function ownerReplyAfter(lead: Business, changedAt: Date): Promise<Message | null> {
  const owner = (await ownerOf(lead)).trim().toLowerCase();
  if (!owner) return null;
  const sent = await firstEmailAfter(lead.id, owner, changedAt);
  return sent && latestReplyAfter(lead.id, owner, sent.at);
}

const isFrom = (message: Message, address: string) => message.fromAddress.toLowerCase() === address && message.senderCheck !== "unverified";

async function refuseUnlessOwnerWroteLast(lead: Business): Promise<void> {
  const rows = await (await db())
    .select()
    .from(messages)
    .where(and(eq(messages.businessId, lead.id), eq(messages.direction, "in"), ne(messages.kind, "automatic")))
    .orderBy(desc(messages.at));
  const latest = rows.find(writtenByAPerson);
  if (latest && isFrom(latest, (await ownerOf(lead)).trim().toLowerCase())) return;
  throw new BotError(409, "We couldn't confirm the owner wrote that. Send them the review link, or ask them to press the button in their portal.");
}

/**
 * Refuses unless the newest email a person sent about this business is the owner's and did not fail Google's sender
 * check. Mail stored before the check was recorded is accepted.
 */
export async function requireOwnerMail(lead: Business): Promise<void> {
  await syncMailIfStale(0);
  await refuseUnlessOwnerWroteLast(lead);
}

/**
 * Refuses unless we emailed the owner after the newest change and they wrote back after that email. This shows they
 * saw something and answered; what they answered is the bot's to read. A later email that isn't verifiably the owner's
 * refuses too, since it may be the answer the bot read. Returns the owner's reply.
 */
export async function requireOwnerApproval(lead: Business, changedAt: Date): Promise<Message> {
  await syncMailIfStale(0);
  const reply = await ownerReplyAfter(lead, changedAt);
  if (!reply) {
    throw new BotError(
      409,
      "Not published. The owner hasn't answered since we sent them these changes. Send the link (POST /leads/<id>/review-link, or the previewLink for a design change) with POST /leads/<id>/reply, and publish after they write that it looks good. They can also press Publish on the review page.",
    );
  }
  await refuseUnlessOwnerWroteLast(lead);
  return reply;
}
