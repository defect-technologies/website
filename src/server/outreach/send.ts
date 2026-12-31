import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { record } from "../activity";
import { closeFlagsOn } from "../bots/flags";
import type { Founder } from "../auth/session";
import { db } from "../db/client";
import { businesses, messages, type Business, type Mailbox } from "../db/schema";
import { advanceStage, blockedContacts, businessById, updateBusiness } from "../leads/businesses";
import { isBlocked } from "../leads/contactKeys";
import { checkLeadPreview, PREVIEW_CHECKER } from "../leads/previewLiveness";
import { askFounder, unconfirmedSendHeadline } from "../mail/founderCards";
import { SendOutcomeUnknown } from "../mail/gmail";
import { coldMailboxes, deliver, deliverCold } from "../mail/outbox";
import type { OutgoingEmail } from "../mail/mime";
import { htmlFor } from "../bots/reply";
import { requestThreads } from "../inbound/threads";
import { STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { outreachSettings } from "../settings";
import { unsentStage } from "@/lib/stages";
import { sendRefusal } from "@/lib/previewLiveness";
import { isTest } from "@/lib/testBusiness";
import { blockers, composeBody, composeSubject, firstKindFor, type EmailKind, type RequestThread, type SendContext } from "./compose";
import { EMAILED_FOR_ANOTHER, emailedAddresses, emailedForAnother } from "./emailed";
import { undeliverableReason } from "./mailCheck";
import { PACIFIC_MIDNIGHT } from "./pacificDay";
import { sentToday } from "./queue";
import { TEST_MAIL_REFUSAL } from "../leads/testMark";

export type SendResult = { ok: true; to: string } | { ok: false; error: string };

export type Recipients = { to: string[]; cc: string[]; bcc: string[] };

/** The email as the founder rewrote it on the queue card, sent in place of the template. */
export type EmailEdits = Recipients & { subject: string; body: string };

const everyone = ({ to, cc, bcc }: Recipients) => [...to, ...cc, ...bcc];

const CLAIM_COLUMN = { first: businesses.firstSentAt, follow_up: businesses.followUpSentAt, requested: businesses.firstSentAt } as const;
const CLAIM_FIELD = { first: "firstSentAt", follow_up: "followUpSentAt", requested: "firstSentAt" } as const;
const isCold = (kind: EmailKind) => kind !== "requested";
/** A follow-up is only for someone who was emailed and has not answered. */
const unanswered = and(isNull(businesses.repliedAt), inArray(businesses.stage, ["sent", "clicked"]));

/** The contact and source the lead had when its email was written. A request accepted since then changes both. */
type WrittenFor = Pick<Business, "email" | "source">;
const stillWrittenFor = ({ email, source }: WrittenFor) => and(eq(businesses.email, email), eq(businesses.source, source));

type Claim = "claimed" | "taken" | "capped";

/** Cold emails sent today, plus those claimed today whose message is not saved yet, so a send in flight counts. */
const coldEmailsToday = sql`(
  (select count(*) from messages where direction = 'out' and kind in ('first', 'follow_up') and at >= ${PACIFIC_MIDNIGHT})
  + (select count(*) from businesses b where b.source not in ('request', 'test') and (
      (b.first_sent_at >= ${PACIFIC_MIDNIGHT} and not exists (select 1 from messages m where m.business_id = b.id and m.kind = 'first'))
      or (b.follow_up_sent_at >= ${PACIFIC_MIDNIGHT} and not exists (select 1 from messages m where m.business_id = b.id and m.kind = 'follow_up'))))
)`;

/**
 * Marks the email as going out in one statement, so a double click or both founders at once can't send it twice.
 * A cold email is claimed under a lock that also counts the day's sends, so two founders can't both take the last one.
 */
async function claim(kind: EmailKind, id: string, writtenFor: WrittenFor, dailyLimit: number): Promise<Claim> {
  const column = CLAIM_COLUMN[kind];
  const open = and(eq(businesses.id, id), isNull(column), stillWrittenFor(writtenFor), kind === "follow_up" ? unanswered : undefined);
  const claimOne = (database: Pick<Awaited<ReturnType<typeof db>>, "update">, withinLimit = sql`true`) =>
    database
      .update(businesses)
      .set({ [CLAIM_FIELD[kind]]: new Date() })
      .where(and(open, withinLimit))
      .returning({ id: businesses.id });
  if (!isCold(kind)) return (await claimOne(await db())).length > 0 ? "claimed" : "taken";
  return (await db()).transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext('cold-send-cap'))`);
    if ((await claimOne(transaction, sql`${coldEmailsToday} < ${dailyLimit}`)).length > 0) return "claimed";
    const [unsent] = await transaction.select({ id: businesses.id }).from(businesses).where(open);
    return unsent ? "capped" : "taken";
  });
}

async function release(kind: EmailKind, id: string) {
  await updateBusiness(id, { [CLAIM_FIELD[kind]]: null });
}

async function firstSubject(business: Business) {
  const [first] = await (await db())
    .select({ subject: messages.subject })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.kind, "first")));
  return first?.subject ?? "";
}

type Prepared = { business: Business; writtenFor: WrittenFor; recipients: Recipients; subject: string; body: string; thread: RequestThread | null };

/** Why one of the addresses a founder typed can't get this email: every To, CC and BCC is checked. */
function refusedRecipient(kind: EmailKind, lead: Business, edits: EmailEdits | undefined, { blocked, emailed }: SendContext) {
  if (!edits) return null;
  const optedOut = everyone(edits).find((email) => isBlocked(blocked, { email }));
  if (optedOut) return `${optedOut} opted out, so it can't be emailed.`;
  const repeated = isCold(kind) ? everyone(edits).find((email) => emailedForAnother(email, lead, emailed)) : undefined;
  return repeated ? `${repeated} ${EMAILED_FOR_ANOTHER}` : null;
}

const dailyLimitReached = (limit: number) => `You've sent today's ${limit}. Raise the limit in Settings > Automation, or send tomorrow.`;

/** Why this kind of email can't go to the lead as it is now, or null. */
function refusedKind(kind: EmailKind, lead: Business, sent: number, limit: number): string | null {
  if (isTest(lead)) return TEST_MAIL_REFUSAL;
  if (isCold(kind) && sent >= limit) return dailyLimitReached(limit);
  if (kind === "follow_up" || kind === firstKindFor(lead)) return null;
  return "Nothing was sent. They asked us for a website since this email was written. Open it again to see who it goes to now.";
}

/** Every email links to the preview, so it is asked whether it still answers just before one goes out. */
async function previewRefusal(business: Business): Promise<string | null> {
  return sendRefusal(business.previewUrl, await checkLeadPreview(business, PREVIEW_CHECKER));
}

const recipientsOf = (business: Business, edits?: EmailEdits): Recipients =>
  edits ? { to: edits.to, cc: edits.cc, bcc: edits.bcc } : { to: [business.email], cc: [], bcc: [] };

/** What is asked over the network just before an email goes: can each address get it, and is the preview still up? */
async function unreachableReason(business: Business, recipients: Recipients, { mailboxes }: SendContext): Promise<string | null> {
  const undeliverable = mailboxes ? await undeliverableReason(everyone(recipients)) : null;
  return undeliverable ?? (await previewRefusal(business));
}

async function prepare(kind: EmailKind, id: string, problem?: string, edits?: EmailEdits): Promise<Prepared | string> {
  const [stored, settings, blocked, emailed, sent, mailboxes] = await Promise.all([businessById(id), outreachSettings(), blockedContacts(), emailedAddresses(), sentToday(), coldMailboxes()]);
  if (!stored) return "That business no longer exists.";
  const notNow = refusedKind(kind, stored, sent, settings.dailyLimit);
  if (notNow) return notNow;
  const context = { blocked, emailed, mailboxes };
  const refused = refusedRecipient(kind, stored, edits, context);
  if (refused) return refused;
  const business = edits ? { ...stored, email: edits.to[0] } : stored;
  const body = edits?.body ?? composeBody(kind, business, settings, problem);
  const thread = kind === "requested" ? ((await requestThreads([business.id])).get(business.id) ?? null) : null;
  const subject = edits?.subject ?? composeSubject(kind, business, settings, await firstSubject(business), thread);
  const problems = blockers(business, settings, context, body, { kind, edited: Boolean(edits), subject });
  if (problems.length > 0) return problems[0];
  const recipients = recipientsOf(business, edits);
  const unreachable = await unreachableReason(business, recipients, context);
  if (unreachable) return unreachable;
  return { business, writtenFor: stored, recipients, subject, body, thread };
}

/** A business that asked us hears from hello@defect.tech as the team, in the thread they asked in. */
const addressed = ({ to, cc, bcc }: Recipients) => ({ to: to.join(", "), cc, bcc });

function requestedEmail({ recipients, subject, body, thread }: Prepared, from: Mailbox | null): OutgoingEmail {
  return {
    from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" },
    ...addressed(recipients),
    subject,
    body,
    html: htmlFor(body),
    threadId: thread?.threadId ?? null,
    inReplyTo: thread?.headerMessageId || null,
  };
}

/**
 * Cold email goes out as plain text from one person: no HTML, images or List-Unsubscribe header,
 * which spam filters read as a mailing from a new domain. The opt-out stays in the body.
 */
function outgoing(kind: EmailKind, prepared: Prepared, from: Mailbox | null, senderName: string): OutgoingEmail {
  if (kind === "requested") return requestedEmail(prepared, from);
  const { business, recipients, subject, body } = prepared;
  return {
    from: { name: senderName, email: from?.email ?? "outbox@dev.localhost" },
    ...addressed(recipients),
    subject,
    body,
    threadId: kind === "follow_up" ? business.threadId : null,
    inReplyTo: kind === "follow_up" ? business.firstMessageHeaderId : null,
  };
}

/** Keeps an address the founder typed on the card, unless the lead's contact changed while the email went out. */
async function keepTypedAddress({ business, writtenFor }: Prepared) {
  if (business.email === writtenFor.email) return;
  await (await db())
    .update(businesses)
    .set({ email: business.email, updatedAt: new Date() })
    .where(and(eq(businesses.id, business.id), stillWrittenFor(writtenFor)));
}

async function remember(kind: EmailKind, prepared: Prepared, delivery: Awaited<ReturnType<typeof deliver>>, founder: Founder, problem?: string) {
  const { business } = prepared;
  const now = new Date();
  await (await db()).insert(messages).values({
    businessId: business.id,
    mailboxId: delivery.mailbox?.id ?? null,
    direction: "out",
    kind,
    gmailId: delivery.gmailId,
    threadId: delivery.threadId,
    headerMessageId: delivery.headerMessageId,
    fromAddress: delivery.email.from.email,
    toAddress: delivery.email.to,
    subject: delivery.email.subject,
    body: delivery.email.body,
    sentBy: founder.email,
  }).onConflictDoNothing();
  const firstFields = kind !== "follow_up" ? { threadId: delivery.threadId, firstMessageHeaderId: delivery.headerMessageId, mailboxId: delivery.mailbox?.id ?? null } : {};
  const problemField = problem ? { emailProblem: problem } : {};
  await updateBusiness(business.id, { ...firstFields, ...problemField, emailDraft: null, lastContactAt: now });
  await keepTypedAddress(prepared);
  await advanceStage(business.id, "sent");
  await record(founder.email, SENT_ACTION[kind], { businessId: business.id, detail: everyone(prepared.recipients).join(", ") });
}

const SENT_ACTION: Record<EmailKind, string> = { first: "sent first email", follow_up: "sent follow-up", requested: "sent the preview they asked for" };

type Delivered = Awaited<ReturnType<typeof deliver>>;

/** A cold email goes from the cold sender (a follow-up from its thread's inbox); a request email from hello@. */
async function deliverKind(kind: EmailKind, prepared: Prepared, senderName: string): Promise<Delivered> {
  const compose = (from: Mailbox | null) => outgoing(kind, prepared, from, senderName);
  if (!isCold(kind)) return deliver(compose, await studioMailboxId());
  return deliverCold(compose, kind === "follow_up" ? prepared.business.mailboxId : null);
}

const CHECK_SENT: Record<EmailKind, string> = {
  first: "Check Sent in Gmail. If it is not there, press It was not sent on their page.",
  requested: "Check Sent in Gmail. If it is not there, press It was not sent on their page.",
  follow_up: "Check Sent in Gmail. No other follow-up goes to them by itself.",
};

/** Tells the founders, and never hides the send's own error behind a card that could not be raised. */
async function askWhetherItWentOut(kind: EmailKind, { business }: Prepared, error: Error) {
  await askFounder(business, { headline: unconfirmedSendHeadline(business), ask: CHECK_SENT[kind], details: error.message, topic: "email-quality" }).catch((flagError) =>
    console.error("[send] card after an unconfirmed send", flagError),
  );
}

/** Opens the claim again only when Gmail certainly did not take the email. After a send with no answer it stays closed. */
async function deliverOrRelease(kind: EmailKind, prepared: Prepared, senderName: string): Promise<Delivered | SendResult> {
  try {
    return await deliverKind(kind, prepared, senderName);
  } catch (error) {
    if (error instanceof SendOutcomeUnknown) {
      await askWhetherItWentOut(kind, prepared, error);
      return { ok: false, error: `${error.message} Look in Sent in Gmail before sending it again.` };
    }
    await release(kind, prepared.business.id);
    return { ok: false, error: `Nothing was sent. ${(error as Error).message}` };
  }
}

const RECORD_ATTEMPTS = 2;

/** Gmail has the email by now, so a failed save must never undo the claim. The sync stores the message by its Gmail ID later. */
async function rememberAfterSend(kind: EmailKind, prepared: Prepared, delivery: Delivered, founder: Founder, problem?: string) {
  let failure: unknown;
  for (let attempt = 0; attempt < RECORD_ATTEMPTS; attempt += 1) {
    try {
      return await remember(kind, prepared, delivery, founder, problem);
    } catch (error) {
      failure = error;
    }
  }
  const id = prepared.business.id;
  await advanceStage(id, "sent").catch((error) => console.error("[send] stage after a sent email", error));
  await record(founder.email, "sent an email but could not save it", { businessId: id, detail: `Gmail ID ${delivery.gmailId}: ${(failure as Error).message}` }).catch((error) =>
    console.error("[send] note after a sent email", error),
  );
}

const NOT_CLAIMED: Record<EmailKind, string> = {
  first: "Nothing was sent. This one already went out, or their contact just changed. Open it again to check.",
  requested: "Nothing was sent. This one already went out, or their contact just changed. Open it again to check.",
  follow_up: "Nothing was sent. They answered, it already went out, or their contact just changed.",
};

export async function sendOutreach(kind: EmailKind, id: string, founder: Founder, problem?: string, edits?: EmailEdits): Promise<SendResult> {
  const prepared = await prepare(kind, id, problem, edits);
  if (typeof prepared === "string") return { ok: false, error: prepared };
  const { senderName, dailyLimit } = await outreachSettings();
  const claimed = await claim(kind, id, prepared.writtenFor, dailyLimit);
  if (claimed === "capped") return { ok: false, error: dailyLimitReached(dailyLimit) };
  if (claimed === "taken") return { ok: false, error: NOT_CLAIMED[kind] };
  const delivery = await deliverOrRelease(kind, prepared, senderName);
  if ("ok" in delivery) return delivery;
  await rememberAfterSend(kind, prepared, delivery, founder, problem);
  return { ok: true, to: prepared.recipients.to.join(", ") };
}

/** Sets a lead aside without emailing it. It stays in the pipeline as lost and can be moved back. */
export async function skipLead(business: Business, founder: Founder, reason: string) {
  const id = business.id;
  await updateBusiness(id, { stage: "lost", note: [business.note, reason].filter(Boolean).join("\n") });
  await record(founder.email, "skipped", { businessId: id, detail: reason });
}

/** A skipped lead goes back to the stage that keeps it in the queue it came from. One with no preview yet is new again. */
export async function unskipLead(business: Business, founder: Founder) {
  const stage = business.firstSentAt ? (business.clickedAt ? "clicked" : "sent") : unsentStage(business);
  await updateBusiness(business.id, { stage });
  await record(founder.email, "put back in the queue", { businessId: business.id });
}

/** A send that should have finished by now: it was claimed, and nothing says the email went. */
const SEND_SETTLES_AFTER_MS = 2 * 60 * 1000;

export const isUnconfirmedSend = (business: Pick<Business, "stage" | "firstSentAt">, now = Date.now()) =>
  business.stage === "preview_built" && business.firstSentAt !== null && now - business.firstSentAt.getTime() > SEND_SETTLES_AFTER_MS;

/** A founder looked in Sent and the email is not there, so it may be sent again. */
export async function releaseUnsent(id: string, founder: Founder) {
  const business = await businessById(id);
  if (!business || !isUnconfirmedSend(business)) return;
  await release("first", id);
  await closeFlagsOn(id, ["email-quality"], "Closed itself: the email was not sent, so it can go again.", founder.email, unconfirmedSendHeadline(business));
  await record(founder.email, "said an unconfirmed email was not sent", { businessId: id });
}
