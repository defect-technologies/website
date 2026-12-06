import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { SENT_FROM_GMAIL } from "@/lib/senders";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, mailboxes, messages, settings, type Business, type Mailbox } from "../db/schema";
import { recordUnmatchedEmail } from "../inbound/requests";
import { advanceStage, optOut, updateBusiness } from "../leads/businesses";
import { stagesBefore } from "@/lib/stages";
import { mailSince, MailboxNeedsReconnect, type IncomingEmail } from "./gmail";
import { SHARED_MAIL_DOMAINS } from "../leads/contactKeys";
import { domainOf } from "./mime";
import { connectedMailboxes } from "./outbox";

const FIRST_SYNC_WINDOW = 14 * 24 * 60 * 60 * 1000;

const OPT_OUT_WORDS = /\b(no thanks|no thank you|unsubscribe|remove me|stop emailing|not interested)\b/i;

export function looksLikeOptOut(body: string) {
  return OPT_OUT_WORDS.test(body.slice(0, 400));
}

type Lead = Pick<Business, "id" | "email" | "ownerEmail" | "website" | "placeId" | "stage" | "repliedAt" | "lastContactAt">;
const leadColumns = {
  id: businesses.id,
  email: businesses.email,
  placeId: businesses.placeId,
  ownerEmail: businesses.ownerEmail,
  website: businesses.website,
  stage: businesses.stage,
  repliedAt: businesses.repliedAt,
  lastContactAt: businesses.lastContactAt,
};

type Index = { byThread: Map<string, Lead>; byEmail: Map<string, Lead>; byDomain: Map<string, Lead> };

function indexBusinesses(all: Lead[], threads: { threadId: string | null; businessId: string }[]): Index {
  const byId = new Map(all.map((b) => [b.id, b]));
  const index: Index = { byThread: new Map(), byEmail: new Map(), byDomain: new Map() };
  for (const { threadId, businessId } of threads) {
    const business = byId.get(businessId);
    if (threadId && business) index.byThread.set(threadId, business);
  }
  for (const business of all) {
    for (const address of [business.email, business.ownerEmail].filter(Boolean)) index.byEmail.set(address.toLowerCase(), business);
    for (const domain of [domainOf(business.website), domainOf(business.email)]) {
      if (domain && !SHARED_MAIL_DOMAINS.has(domain)) index.byDomain.set(domain, business);
    }
  }
  return index;
}

/** Thread first, then the exact address, then its company domain. Unmatched mail is left alone. */
function matchBusiness(threadId: string, address: string, index: Index): Lead | undefined {
  return index.byThread.get(threadId) ?? index.byEmail.get(address) ?? index.byDomain.get(domainOf(address));
}

/** The cold inbox copies its mail to hello@, so the same email (one Message-ID) can arrive through two inboxes. */
async function alreadyStored(email: IncomingEmail, business: Lead): Promise<boolean> {
  if (!email.headerMessageId) return false;
  const [found] = await (await db())
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.headerMessageId, email.headerMessageId)))
    .limit(1);
  return Boolean(found);
}

async function store(mailbox: Mailbox, email: IncomingEmail, business: Lead, direction: "in" | "out"): Promise<boolean> {
  if (await alreadyStored(email, business)) return false;
  const inserted = await (await db())
    .insert(messages)
    .values({
      businessId: business.id,
      mailboxId: mailbox.id,
      direction,
      kind: direction === "in" ? "inbound" : "reply",
      gmailId: email.gmailId,
      threadId: email.threadId,
      headerMessageId: email.headerMessageId,
      fromAddress: email.from,
      toAddress: email.to,
      subject: email.subject,
      body: email.body,
      sentBy: direction === "out" ? SENT_FROM_GMAIL : "",
      at: email.at,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  return inserted.length > 0;
}

/** A paying client who writes "unsubscribe" means the monthly report, not their plan, so only a prospect opts out this way. */
const canOptOutByReply = (business: Lead) => stagesBefore("paid").includes(business.stage);

/** "No thanks" ends it: the business and the address they wrote from go on the do-not-contact list, as the bots' opt-out does. */
async function optOutByReply(business: Lead, email: IncomingEmail) {
  await optOut(business, `Replied "${email.body.slice(0, 80).trim()}"`, [{ email: email.from }]);
  await record("mail sync", "opted out by reply", { businessId: business.id, detail: email.from });
}

async function noteReply(business: Lead, email: IncomingEmail) {
  await updateBusiness(business.id, { repliedAt: business.repliedAt ?? email.at, lastContactAt: email.at });
  if (looksLikeOptOut(email.body) && canOptOutByReply(business)) return optOutByReply(business, email);
  await advanceStage(business.id, "replied");
  const detail = looksLikeOptOut(email.body) ? "looks like an opt-out" : email.from;
  await record("mail sync", "reply received", { businessId: business.id, detail });
}

type InboxIndexes = { replying: Index; everyone: Index };

/** Mail from a lead that isn't replying to us is another bot's, so only mail matching no lead at all goes to the inbound list. */
async function storeUnmatched(mailbox: Mailbox, email: IncomingEmail, everyone: Index): Promise<number> {
  if (matchBusiness(email.threadId, email.from, everyone)) return 0;
  return (await recordUnmatchedEmail(mailbox, email)) ? 1 : 0;
}

async function syncInbox(mailbox: Mailbox, { replying, everyone }: InboxIndexes): Promise<number> {
  const since = mailbox.lastSyncedAt ?? new Date(Date.now() - FIRST_SYNC_WINDOW);
  const startedAt = new Date();
  const batch = await mailSince(mailbox, "inbox", since);
  const incoming = batch.emails.filter((email) => email.from !== mailbox.email);
  let stored = 0;
  for (const email of incoming) {
    const business = matchBusiness(email.threadId, email.from, replying);
    if (!business) stored += await storeUnmatched(mailbox, email, everyone);
    if (!business || !(await store(mailbox, email, business, "in"))) continue;
    await noteReply(business, email);
    stored += 1;
  }
  await (await db()).update(mailboxes).set({ lastSyncedAt: batch.resumeFrom ?? startedAt, lastError: "" }).where(eq(mailboxes.id, mailbox.id));
  return stored;
}

async function noteSent(business: Lead, email: IncomingEmail) {
  if (!business.lastContactAt || business.lastContactAt < email.at) await updateBusiness(business.id, { lastContactAt: email.at });
  await record("mail sync", "saw an email sent from Gmail", { businessId: business.id, detail: email.to });
}

/** Mail the admin sent is already stored under its Gmail ID, so only mail sent from Gmail directly is new here. */
async function syncSent(mailbox: Mailbox, index: Index): Promise<number> {
  const since = mailbox.lastSentSyncedAt ?? new Date(Date.now() - FIRST_SYNC_WINDOW);
  const startedAt = new Date();
  let stored = 0;
  const batch = await mailSince(mailbox, "sent", since);
  for (const email of batch.emails) {
    const business = matchBusiness(email.threadId, email.to, index);
    if (!business || !(await store(mailbox, email, business, "out"))) continue;
    await noteSent(business, email);
    stored += 1;
  }
  await (await db()).update(mailboxes).set({ lastSentSyncedAt: batch.resumeFrom ?? startedAt }).where(eq(mailboxes.id, mailbox.id));
  return stored;
}

async function failMailbox(mailbox: Mailbox, error: unknown) {
  const message = error instanceof MailboxNeedsReconnect ? `${(error as Error).message} Reconnect it.` : (error as Error).message;
  await (await db()).update(mailboxes).set({ lastError: message }).where(eq(mailboxes.id, mailbox.id));
}

export type MailSyncResult = { mailboxes: number; newMessages: number; errors: string[] };

const REPLYING_STAGES: Lead["stage"][] = ["sent", "clicked", "replied", "paid", "live"];

/** Mail we send can go to a lead before its first tracked email, so Sent also matches leads with a built preview. */
const EMAILED_STAGES: Lead["stage"][] = ["preview_built", ...REPLYING_STAGES];

async function syncMailbox(mailbox: Mailbox, inbound: InboxIndexes, outbound: Index): Promise<number> {
  return (await syncInbox(mailbox, inbound)) + (await syncSent(mailbox, outbound));
}

export async function syncMail(): Promise<MailSyncResult> {
  const all = await connectedMailboxes();
  const database = await db();
  const [allLeads, threads] = await Promise.all([
    database.select(leadColumns).from(businesses),
    database.selectDistinct({ threadId: messages.threadId, businessId: messages.businessId }).from(messages),
  ]);
  const leads = allLeads.filter((lead) => EMAILED_STAGES.includes(lead.stage));
  const inbound: InboxIndexes = {
    replying: indexBusinesses(
      leads.filter((lead) => REPLYING_STAGES.includes(lead.stage)),
      threads,
    ),
    everyone: indexBusinesses(allLeads, threads),
  };
  const outbound = indexBusinesses(leads, threads);
  const result: MailSyncResult = { mailboxes: all.length, newMessages: 0, errors: [] };
  for (const mailbox of all) {
    try {
      result.newMessages += await syncMailbox(mailbox, inbound, outbound);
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

/** Takes the right to sync in one conditional statement, so a second server instance that asks at the same moment is refused. */
async function claimSync(): Promise<boolean> {
  const now = Date.now();
  const claimed = await (await db())
    .insert(settings)
    .values({ key: SYNC_RUNNING_KEY, value: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: now, updatedAt: new Date() },
      setWhere: sql`(${settings.value} #>> '{}')::bigint < ${now - SYNC_CLAIM_LEASE_MS}`,
    })
    .returning({ key: settings.key });
  return claimed.length > 0;
}

async function releaseSync() {
  await (await db()).update(settings).set({ value: 0, updatedAt: new Date() }).where(eq(settings.key, SYNC_RUNNING_KEY));
}

async function syncUnderClaim() {
  if (!(await claimSync())) return;
  try {
    await syncMail();
  } finally {
    await releaseSync().catch((error) => console.error("[mail] releasing the sync claim", error));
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
