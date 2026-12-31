import "server-only";
import { and, eq, or } from "drizzle-orm";
import { firstKindFor } from "../outreach/compose";
import { attachmentRecords } from "@/lib/attachments";
import { SENT_FROM_GMAIL } from "@/lib/senders";
import { PIPELINE } from "@/lib/stages";
import { record } from "../activity";
import { closeFlagsHeadlined, closeFlagsOn, raiseFlag } from "../bots/flags";
import { db } from "../db/client";
import { businesses, mailboxes, messages, type Mailbox, type Message } from "../db/schema";
import { recordUnmatchedEmail } from "../inbound/requests";
import { advanceStage, updateBusiness } from "../leads/businesses";
import { claimLease, releaseLease } from "../lease";
import { leadsByDomain } from "../leads/contactKeys";
import { keepClientFiles } from "./attachments";
import { unconfirmedSendHeadline } from "./founderCards";
import { mailSince, MailboxNeedsReconnect, type IncomingEmail } from "./gmail";
import { domainOf } from "./mime";
import { connectedMailboxes } from "./outbox";
import { automaticOf, noteAutomatic, noteReply, type Lead } from "./received";
import { notTest } from "../leads/testMark";

const FIRST_SYNC_WINDOW = 14 * 24 * 60 * 60 * 1000;
/** Gmail can file a message a little late, so each read starts this long before where the last one ended. */
const OVERLAP_MS = 10 * 60_000;

const leadColumns = {
  id: businesses.id,
  slug: businesses.slug,
  founderAnswers: businesses.founderAnswers,
  businessName: businesses.businessName,
  email: businesses.email,
  placeId: businesses.placeId,
  ownerEmail: businesses.ownerEmail,
  website: businesses.website,
  stage: businesses.stage,
  source: businesses.source,
  paidAt: businesses.paidAt,
  firstSentAt: businesses.firstSentAt,
  repliedAt: businesses.repliedAt,
  lastContactAt: businesses.lastContactAt,
  bouncedEmail: businesses.bouncedEmail,
  reportStoppedAt: businesses.reportStoppedAt,
};

type Index = { byThread: Map<string, Lead>; byEmail: Map<string, Lead>; byDomain: Map<string, Lead> };

/** The most advanced lead comes last, so it wins an address or a thread that two leads share. */
function indexBusinesses(all: Lead[], threads: { threadId: string | null; businessId: string }[]): Index {
  const ordered = [...all].sort((a, b) => PIPELINE.indexOf(a.stage) - PIPELINE.indexOf(b.stage));
  const byId = new Map(ordered.map((b) => [b.id, b]));
  const index: Index = { byThread: new Map(), byEmail: new Map(), byDomain: leadsByDomain(ordered) };
  for (const { threadId, businessId } of threads) {
    const business = byId.get(businessId);
    if (threadId && business) index.byThread.set(threadId, business);
  }
  for (const business of ordered) {
    for (const address of [business.email, business.ownerEmail].filter(Boolean)) index.byEmail.set(address.toLowerCase(), business);
  }
  return index;
}

/** Thread first, then the exact address, then the domain of their own website. Unmatched mail is left alone. */
function matchBusiness(threadId: string, address: string, index: Index): Lead | undefined {
  return index.byThread.get(threadId) ?? index.byEmail.get(address) ?? index.byDomain.get(domainOf(address));
}

/** The cold inbox copies its mail to hello@, so the same email (one Message-ID) can arrive through two inboxes. */
async function alreadyStored(email: IncomingEmail, business: Lead): Promise<boolean> {
  const sameEmail = email.headerMessageId ? and(eq(messages.businessId, business.id), eq(messages.headerMessageId, email.headerMessageId)) : undefined;
  const [found] = await (await db())
    .select({ id: messages.id })
    .from(messages)
    .where(or(eq(messages.gmailId, email.gmailId), sameEmail))
    .limit(1);
  return Boolean(found);
}

type Stored = Pick<Message, "direction" | "kind" | "sentBy" | "readAt">;

async function store(mailbox: Mailbox, email: IncomingEmail, business: Lead, stored: Stored): Promise<boolean> {
  const inserted = await (await db())
    .insert(messages)
    .values({
      businessId: business.id,
      mailboxId: mailbox.id,
      ...stored,
      gmailId: email.gmailId,
      threadId: email.threadId,
      headerMessageId: email.headerMessageId,
      fromAddress: email.from,
      toAddress: email.to,
      subject: email.subject,
      body: email.body,
      senderCheck: stored.direction === "in" ? email.senderCheck : "",
      attachments: attachmentRecords(email.attachments),
      at: email.at,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  return inserted.length > 0;
}

/** Mail from a lead is kept at any stage. Spam and trash from anyone else stays where it is. */
async function storeUnmatched(mailbox: Mailbox, email: IncomingEmail): Promise<number> {
  if (email.folder) return 0;
  return (await recordUnmatchedEmail(mailbox, email)) ? 1 : 0;
}

/** A delivery report comes from the mail system, so it is matched by who it failed for when nothing else fits. */
function senderOf(email: IncomingEmail, index: Index): Lead | undefined {
  return matchBusiness(email.threadId, email.from, index) ?? (email.automatic === "bounce" ? index.byEmail.get(email.failedRecipient) : undefined);
}

type Reading = { mailbox: Mailbox; index: Index; ours: Set<string> };

/** The effects come before the insert: a message that fails half way is unsaved, so the next sync runs them again. */
async function receive({ mailbox, index, ours }: Reading, email: IncomingEmail): Promise<number> {
  if (ours.has(email.from)) return 0;
  const business = senderOf(email, index);
  if (!business) return storeUnmatched(mailbox, email);
  if (await alreadyStored(email, business)) return 0;
  const automatic = automaticOf(email, business);
  if (automatic) await noteAutomatic(business, email, automatic);
  else await noteReply(business, email);
  const stored: Stored = { direction: "in", kind: automatic ? "automatic" : "inbound", sentBy: "", readAt: automatic ? email.at : null };
  if (!(await store(mailbox, email, business, stored))) return 0;
  if (!automatic) await keepClientFiles({ mailbox, email, lead: business });
  return 1;
}

/** A first email Gmail never confirmed, found in Sent: it did go out. */
const confirmsSend = (business: Lead, email: IncomingEmail) => business.stage === "preview_built" && Boolean(business.firstSentAt) && email.to === business.email.toLowerCase();

async function completeSend(mailbox: Mailbox, email: IncomingEmail, business: Lead) {
  await updateBusiness(business.id, { threadId: email.threadId, firstMessageHeaderId: email.headerMessageId, mailboxId: mailbox.id });
  await advanceStage(business.id, "sent");
  await closeFlagsOn(business.id, ["email-quality"], "Closed itself: the email is in Sent.", "mail sync", unconfirmedSendHeadline(business));
}

async function noteSent(business: Lead, email: IncomingEmail) {
  if (!business.lastContactAt || business.lastContactAt < email.at) await updateBusiness(business.id, { lastContactAt: email.at });
  await record("mail sync", "saw an email sent from Gmail", { businessId: business.id, detail: email.to });
}

/** Mail the admin sent is already stored under its Gmail ID, so only mail sent from Gmail directly is new here. */
async function recordSent({ mailbox, index }: Reading, email: IncomingEmail): Promise<number> {
  const business = matchBusiness(email.threadId, email.to, index);
  if (!business || (await alreadyStored(email, business))) return 0;
  const confirms = confirmsSend(business, email);
  if (confirms) await completeSend(mailbox, email, business);
  await noteSent(business, email);
  const stored: Stored = { direction: "out", kind: confirms ? firstKindFor(business) : "reply", sentBy: SENT_FROM_GMAIL, readAt: null };
  return (await store(mailbox, email, business, stored)) ? 1 : 0;
}

const withoutNulls = (text: string) => text.replaceAll("\u0000", "");

type Outcome = { stored: number; problems: string[]; resumeAt: Date | null };

/** One message that can't be saved doesn't hold up the others; the next read starts again at the earliest one. */
async function handleAll(emails: IncomingEmail[], handle: (email: IncomingEmail) => Promise<number>): Promise<Outcome> {
  const outcome: Outcome = { stored: 0, problems: [], resumeAt: null };
  for (const email of emails) {
    try {
      outcome.stored += await handle(email);
    } catch (error) {
      console.error("[mail] saving a message", error);
      outcome.problems.push(withoutNulls(`Could not save an email from ${email.from}: ${(error as Error).message}`));
      const again = new Date(email.at.getTime() - 1000);
      if (!outcome.resumeAt || again < outcome.resumeAt) outcome.resumeAt = again;
    }
  }
  return outcome;
}

/** Where the next read starts, plus the overlap it takes off again, so a long backlog still moves forward. */
function nextCursor(points: (Date | null)[], startedAt: Date): Date {
  const unread = points.filter((point) => point !== null).map((point) => point.getTime());
  return unread.length ? new Date(Math.min(...unread) + OVERLAP_MS) : startedAt;
}

async function syncFolder(folder: "received" | "sent", reading: Reading): Promise<{ stored: number; problems: string[] }> {
  const { mailbox } = reading;
  const [column, handle] = folder === "received" ? (["lastSyncedAt", receive] as const) : (["lastSentSyncedAt", recordSent] as const);
  const startedAt = new Date();
  const cursor = mailbox[column] ?? new Date(startedAt.getTime() - FIRST_SYNC_WINDOW);
  const batch = await mailSince(mailbox, folder, new Date(cursor.getTime() - OVERLAP_MS));
  const { stored, problems: unsaved, resumeAt } = await handleAll(batch.emails, (email) => handle(reading, email));
  const problems = [...(batch.problem ? [batch.problem] : []), ...unsaved];
  const lastError = problems[0] ?? "";
  const clearsError = folder === "received" || lastError;
  await (await db())
    .update(mailboxes)
    .set({ [column]: nextCursor([batch.resumeFrom, resumeAt], startedAt), ...(clearsError ? { lastError } : {}) })
    .where(eq(mailboxes.id, mailbox.id));
  return { stored, problems };
}

const stoppedHeadline = (mailbox: Mailbox) => `${mailbox.email} stopped syncing`;

/** An urgent card, so a broken inbox is heard of the first time and not on every sync after it. */
async function announceBrokenInbox(mailbox: Mailbox, message: string) {
  try {
    await raiseFlag("overseer", null, { headline: stoppedHeadline(mailbox), needs: "fix", ask: "Reconnect this inbox in Settings > Connections.", options: [], fixer: "either", topic: "other", urgent: true, details: message });
  } catch (error) {
    console.error("[mail] announcing a broken inbox", error);
  }
}

async function failMailbox(mailbox: Mailbox, error: unknown) {
  const needsReconnect = error instanceof MailboxNeedsReconnect;
  const message = withoutNulls(needsReconnect ? `${error.message} Reconnect it.` : (error as Error).message);
  await (await db())
    .update(mailboxes)
    .set({ lastError: message })
    .where(eq(mailboxes.id, mailbox.id))
    .catch((saveError) => console.error("[mail] saving a mailbox's error", saveError));
  if (needsReconnect && message !== mailbox.lastError) await announceBrokenInbox(mailbox, message);
}

export type MailSyncResult = { mailboxes: number; newMessages: number; errors: string[] };

async function syncMailbox(reading: Reading, result: MailSyncResult) {
  const { mailbox } = reading;
  let clean = true;
  for (const folder of ["received", "sent"] as const) {
    const { stored, problems } = await syncFolder(folder, reading);
    result.newMessages += stored;
    result.errors.push(...problems.map((problem) => `${mailbox.email}: ${problem}`));
    clean &&= problems.length === 0;
  }
  if (clean) await closeFlagsHeadlined({ businessId: null, headline: stoppedHeadline(mailbox) }, "Closed itself: the inbox syncs again.", "mail-sync");
}

export async function syncMail(): Promise<MailSyncResult> {
  const all = await connectedMailboxes();
  const database = await db();
  const [leads, threads] = await Promise.all([
    database.select(leadColumns).from(businesses).where(notTest),
    database.selectDistinct({ threadId: messages.threadId, businessId: messages.businessId }).from(messages),
  ]);
  const index = indexBusinesses(leads, threads);
  const ours = new Set(all.map((mailbox) => mailbox.email.toLowerCase()));
  const result: MailSyncResult = { mailboxes: all.length, newMessages: 0, errors: [] };
  for (const mailbox of all) {
    try {
      await syncMailbox({ mailbox, index, ours }, result);
    } catch (error) {
      await failMailbox(mailbox, error);
      result.errors.push(`${mailbox.email}: ${(error as Error).message}`);
    }
  }
  return result;
}

export const BOT_READ_FRESH_MS = 2 * 60 * 1000;

/**
 * The bots run more often than the half-hourly sync, so a bot read first pulls in new mail when any
 * inbox was last read more than freshForMs ago. An interested prospect hears back on the next run.
 */
let syncBeforeBotRead: Promise<void> | null = null;

const SYNC_RUNNING_KEY = "sync.mail.running";
/** A sync that stopped without releasing its claim is taken over after this long. */
const SYNC_CLAIM_LEASE_MS = 5 * 60 * 1000;

async function syncUnderClaim() {
  if (!(await claimLease(SYNC_RUNNING_KEY, SYNC_CLAIM_LEASE_MS))) return;
  try {
    await syncMail();
  } finally {
    await releaseLease(SYNC_RUNNING_KEY).catch((error) => console.error("[mail] releasing the sync claim", error));
  }
}

export async function syncMailIfStale(freshForMs: number) {
  const stale = (await connectedMailboxes()).some((mailbox) => !mailbox.lastSyncedAt || Date.now() - mailbox.lastSyncedAt.getTime() >= freshForMs);
  if (!stale) return;
  syncBeforeBotRead ??= syncUnderClaim()
    .catch((error) => console.error("[mail] sync before a bot read", error))
    .finally(() => {
      syncBeforeBotRead = null;
    });
  await syncBeforeBotRead;
}
