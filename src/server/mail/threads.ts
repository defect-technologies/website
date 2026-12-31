import "server-only";
import { isTest } from "@/lib/testBusiness";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { FOUNDER_READS } from "@/lib/flags";
import { STUDIO_NAME } from "@/lib/senders";
import { PREVIEW_LENGTH } from "@/lib/inbound";
import { isClient } from "@/lib/stages";
import { record } from "../activity";
import { closeFlagsOn } from "../bots/flags";
import type { Founder } from "../auth/session";
import { db } from "../db/client";
import { businesses, messages, type Business, type Message } from "../db/schema";
import { blockedContacts, businessById, updateBusiness } from "../leads/businesses";
import { isBlocked } from "../leads/contactKeys";
import { devShortcutsEnabled } from "../env";
import { SendOutcomeUnknown } from "./gmail";
import { withSalesFinePrint } from "../outreach/finePrint";
import { outreachSettings } from "../settings";
import { connectedMailboxes, deliverExactly } from "./outbox";
import { replyPlan } from "./route";
import { TEST_MAIL_REFUSAL } from "../leads/testMark";

export type ThreadSummary = {
  business: Pick<Business, "id" | "businessName" | "email" | "stage" | "priceArm">;
  lastAt: Date;
  lastDirection: "out" | "in";
  lastBody: string;
  unread: number;
};

/** One row per business that has any mail, newest conversation first. */
export async function threadSummaries(): Promise<ThreadSummary[]> {
  const database = await db();
  const latest = database
    .selectDistinctOn([messages.businessId], {
      businessId: messages.businessId,
      at: messages.at,
      direction: messages.direction,
      body: sql<string>`left(${messages.body}, ${sql.raw(String(PREVIEW_LENGTH))})`.as("body"),
    })
    .from(messages)
    .where(ne(messages.kind, "automatic"))
    .orderBy(messages.businessId, desc(messages.at))
    .as("latest");
  const unread = database
    .select({ businessId: messages.businessId, count: sql<number>`count(*)::int`.as("count") })
    .from(messages)
    .where(and(eq(messages.direction, "in"), isNull(messages.readAt)))
    .groupBy(messages.businessId)
    .as("unread");
  const rows = await database
    .select({
      id: businesses.id,
      businessName: businesses.businessName,
      email: businesses.email,
      stage: businesses.stage,
      priceArm: businesses.priceArm,
      lastAt: latest.at,
      lastDirection: latest.direction,
      lastBody: latest.body,
      unread: sql<number>`coalesce(${unread.count}, 0)::int`,
    })
    .from(latest)
    .innerJoin(businesses, eq(businesses.id, latest.businessId))
    .leftJoin(unread, eq(unread.businessId, latest.businessId))
    .orderBy(desc(latest.at));
  return rows.map(({ lastAt, lastDirection, lastBody, unread: count, ...business }) => ({
    business,
    lastAt,
    lastDirection,
    lastBody,
    unread: count,
  }));
}

/** How many received messages nobody has read yet, counted without loading any thread. */
export async function unreadMessageCount(): Promise<number> {
  const [row] = await (await db())
    .select({ total: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.direction, "in"), isNull(messages.readAt)));
  return row?.total ?? 0;
}

export async function threadFor(businessId: string): Promise<Message[]> {
  return (await db()).select().from(messages).where(eq(messages.businessId, businessId)).orderBy(asc(messages.at));
}

export async function markThreadRead(businessId: string) {
  await (await db())
    .update(messages)
    .set({ readAt: new Date() })
    .where(and(eq(messages.businessId, businessId), eq(messages.direction, "in"), isNull(messages.readAt)));
}

function replySubject(thread: Message[], business: Business) {
  const subject = thread.findLast((m) => m.subject && m.kind !== "automatic")?.subject ?? business.businessName;
  return subject.startsWith("Re:") ? subject : `Re: ${subject}`;
}

type Plan = ReturnType<typeof replyPlan<Awaited<ReturnType<typeof connectedMailboxes>>[number]>>;

/** Why nothing may go to this address from here, or null. */
async function refusal(business: Business, plan: Plan): Promise<string | null> {
  if (isTest(business)) return TEST_MAIL_REFUSAL;
  if (business.stage === "opted_out") return "They opted out. Nothing more can be sent to them.";
  if (!isClient(business) && isBlocked(await blockedContacts(), { email: plan.to })) return `${plan.to} opted out, so it can't be emailed.`;
  if (business.bouncedEmail && plan.to.toLowerCase() === business.bouncedEmail) return "That address bounced. Change the email address first.";
  if (!plan.mailbox && !devShortcutsEnabled) return "The inbox this email has to go from isn't connected. Check Settings > Connections.";
  return null;
}

async function deliverReply(business: Business, thread: Message[], plan: Plan, body: string, founder: Founder) {
  const delivery = await deliverExactly(
    (from) => ({
      from: { name: plan.asStudio ? STUDIO_NAME : founder.name, email: from?.email ?? "outbox@dev.localhost" },
      to: plan.to,
      subject: replySubject(thread, business),
      body,
      threadId: plan.threadId,
      inReplyTo: plan.inReplyTo,
    }),
    plan.mailbox,
  );
  await (await db()).insert(messages).values({
    businessId: business.id,
    mailboxId: delivery.mailbox?.id ?? null,
    direction: "out",
    kind: "reply",
    gmailId: delivery.gmailId,
    threadId: delivery.threadId,
    headerMessageId: delivery.headerMessageId,
    fromAddress: delivery.email.from.email,
    toAddress: delivery.email.to,
    subject: delivery.email.subject,
    body: delivery.email.body,
    sentBy: founder.email,
  });
  await updateBusiness(business.id, { lastContactAt: new Date() });
  await closeFlagsOn(business.id, [...FOUNDER_READS], "Closed itself: the client got a reply.", founder.email);
  await record(founder.email, "replied", { businessId: business.id, detail: delivery.email.to });
}

const sendFailure = (error: unknown) =>
  error instanceof SendOutcomeUnknown ? "Gmail did not confirm. Check Sent in Gmail before sending again." : `Nothing was sent. ${(error as Error).message}`;

export async function sendReply(businessId: string, body: string, founder: Founder): Promise<{ ok: boolean; error?: string }> {
  const business = await businessById(businessId);
  if (!business) return { ok: false, error: "That business no longer exists." };
  if (!body.trim()) return { ok: false, error: "Write something first." };
  const [thread, mailboxes] = await Promise.all([threadFor(businessId), connectedMailboxes()]);
  const plan = replyPlan(business, thread, mailboxes);
  const refused = await refusal(business, plan);
  if (refused) return { ok: false, error: refused };
  const finePrinted = withSalesFinePrint(business, body.trim(), await outreachSettings());
  if (!finePrinted.ok) return finePrinted;
  try {
    await deliverReply(business, thread, plan, finePrinted.body, founder);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: sendFailure(error) };
  }
}
