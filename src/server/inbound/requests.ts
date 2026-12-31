import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, ne, notInArray, type SQL } from "drizzle-orm";
import { awaitsReplyAfterAnswer, INBOUND_PRICE_ARM, isAutomaticMail, type InboundKind, type InboundSource, type InboundStatus } from "@/lib/inbound";
import { attachmentRecords } from "@/lib/attachments";
import { replySubject } from "@/lib/emailLinks";
import { isClient, unsentStage, type Stage } from "@/lib/stages";
import { record } from "../activity";
import type { Cap } from "../attempts";
import { db } from "../db/client";
import { businesses, flags, inboundRequests, messages, type Business, type InboundRequest, type Mailbox } from "../db/schema";
import { env } from "../env";
import { emailFounders } from "../flags/notify";
import { resolveFlag } from "../bots/flags";
import { htmlFor } from "../bots/reply";
import { blockedContacts, businessById, updateBusiness } from "../leads/businesses";
import { isBlocked, isSharedMailDomain, leadsByDomain } from "../leads/contactKeys";
import { newLinkCode, uniqueSlug } from "../leads/import";
import { turnedAway } from "../leads/turnedAway";
import { SendOutcomeUnknown, type IncomingEmail } from "../mail/gmail";
import { domainOf } from "../mail/mime";
import { deliver } from "../mail/outbox";
import { STUDIO_INBOX, STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { requestPreview } from "../runner/jobs";
import { notTest } from "../leads/testMark";

/** A refusal a founder or the form can show as is. */
export class InboundError extends Error {}

export const requestLink = (id: string) => `${env.siteUrl()}/admin/inbox?r=${id}`;

/** A keyed hash, so the stored value can't be turned back into the address. */
export function hashAddress(ip: string): string {
  return createHmac("sha256", env.authSecret()).update(`inbound-form:${ip}`).digest("base64url");
}

/** One address may send the form 3 times an hour, and the form takes 50 requests a day in all. */
export function formCaps(ipHash: string): Cap[] {
  return [
    { bucket: `start|${ipHash}`, limit: 3, minutes: 60 },
    { bucket: "start-day", limit: 50, minutes: 24 * 60 },
  ];
}

export async function tellFoundersAbout(request: InboundRequest) {
  const where = request.website || "No website yet";
  const body = [`${request.businessName || request.email} asked us for a website.`, where, request.about, `Approve or turn it down: ${requestLink(request.id)}`];
  await emailFounders(`Website request: ${request.businessName || request.email}`, body.filter(Boolean).join("\n\n")).catch((error) => console.error("[inbound] tell founders", error));
}

export type FormRequest = Pick<InboundRequest, "name" | "email" | "businessName" | "website" | "about">;

export async function createFormRequest(input: FormRequest, ipHash: string): Promise<InboundRequest> {
  const [created] = await (await db())
    .insert(inboundRequests)
    .values({ ...input, source: "form", kind: "request", ipHash })
    .returning();
  await record("website form", "website request received", { detail: `${input.businessName} (${input.email})` });
  await tellFoundersAbout(created);
  return created;
}

/** Our own mail, the founders' and mail a program sent never need sorting. */
function needsSorting(email: IncomingEmail): boolean {
  const from = email.from.toLowerCase();
  if (email.automatic) return false;
  if (isAutomaticMail({ from, subject: email.subject })) return false;
  if (env.founderEmails().includes(from)) return false;
  return domainOf(from) !== domainOf(STUDIO_INBOX);
}

/** Mail sync calls this for mail to hello@defect.tech from someone who matches no lead. */
export async function recordUnmatchedEmail(mailbox: Mailbox, email: IncomingEmail): Promise<boolean> {
  if (mailbox.email.toLowerCase() !== STUDIO_INBOX || !needsSorting(email)) return false;
  const inserted = await (await db())
    .insert(inboundRequests)
    .values({
      source: "email",
      email: email.from,
      subject: email.subject,
      body: email.body,
      attachments: attachmentRecords(email.attachments),
      gmailId: email.gmailId,
      threadId: email.threadId,
      headerMessageId: email.headerMessageId,
      mailboxId: mailbox.id,
      at: email.at,
    })
    .onConflictDoNothing()
    .returning({ id: inboundRequests.id });
  return inserted.length > 0;
}

export async function inboundById(id: string): Promise<InboundRequest | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await (await db()).select().from(inboundRequests).where(eq(inboundRequests.id, id));
  return row ?? null;
}

export async function openOfKinds(kinds: InboundKind[]): Promise<InboundRequest[]> {
  return (await db())
    .select()
    .from(inboundRequests)
    .where(and(eq(inboundRequests.status, "open"), inArray(inboundRequests.kind, kinds)))
    .orderBy(desc(inboundRequests.at))
    .limit(200);
}

/** Open mail a person wrote, in these kinds. Mail a program sent, recorded before the admin knew to leave it out, is not listed. */
export async function openFromPeople(kinds: InboundKind[]): Promise<InboundRequest[]> {
  return (await openOfKinds(kinds)).filter((request) => request.source !== "email" || !isAutomaticMail({ from: request.email, subject: request.subject }));
}

/** Open mail a founder has to see: their own to answer, and what they answered a card about until a reply goes out. */
export async function openForFounders(): Promise<InboundRequest[]> {
  const open = await openFromPeople(["request", "founder", "unsorted", "bot"]);
  return open.filter((request) => request.kind !== "bot" || awaitsReplyAfterAnswer(request));
}

/** Requests with this status, in these kinds, newest first; the filter runs in the database so old rows are not cut off. */
export async function pastOfKinds(status: InboundStatus, kinds: InboundKind[], limit = 200): Promise<InboundRequest[]> {
  return (await db())
    .select()
    .from(inboundRequests)
    .where(and(eq(inboundRequests.status, status), inArray(inboundRequests.kind, kinds)))
    .orderBy(desc(inboundRequests.at))
    .limit(limit);
}

export async function pastRequests(limit = 200): Promise<InboundRequest[]> {
  return (await db()).select().from(inboundRequests).where(ne(inboundRequests.status, "open")).orderBy(desc(inboundRequests.at)).limit(limit);
}


export type LeadMatcher = (fields: Pick<InboundRequest, "email" | "website">) => Business | null;

/** Finds the lead we already have for a business: the same email address, or a website or company email on the lead's own website domain. */
export async function leadMatcher(): Promise<LeadMatcher> {
  const rows = await (await db()).select().from(businesses).where(notTest);
  const byDomain = leadsByDomain(rows);
  return (fields) => {
    const email = fields.email.toLowerCase();
    const domains = [domainOf(fields.website), domainOf(email)].filter((domain) => domain && !isSharedMailDomain(domain));
    return (
      rows.find((lead) => [lead.email, lead.ownerEmail].some((address) => address.toLowerCase() === email)) ??
      domains.map((domain) => byDomain.get(domain)).find(Boolean) ??
      null
    );
  };
}

export type AcceptFields = Pick<InboundRequest, "name" | "email" | "businessName" | "website" | "about">;

const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

const SOURCE_PHRASE: Record<InboundSource, string> = {
  form: "through the form on defect.tech",
  email: "by email",
  call: "on the booking page at defect.tech",
};

async function createLead(fields: AcceptFields, request: InboundRequest): Promise<Business> {
  const database = await db();
  const slugs = new Set((await database.select({ slug: businesses.slug }).from(businesses)).map((row) => row.slug));
  const [lead] = await database
    .insert(businesses)
    .values({
      slug: uniqueSlug(fields.businessName, slugs),
      linkCode: newLinkCode(),
      businessName: fields.businessName,
      nameConfirmedBy: "owner",
      website: fields.website,
      email: fields.email,
      ownerFirstName: firstNameOf(fields.name),
      brief: fields.website ? "" : fields.about,
      source: "request",
      priceArm: INBOUND_PRICE_ARM,
      foundDate: new Date().toISOString().slice(0, 10),
      note: [`Asked us for a website ${SOURCE_PHRASE[request.source]}.`, fields.website ? fields.about : ""].filter(Boolean).join("\n"),
    })
    .returning();
  return lead;
}

/**
 * A lead we found ourselves becomes a request when they ask before we've emailed them, so they get the request email,
 * not the cold one. It goes to the person who asked: their address and name take the place of the contact we found, and
 * an email saved for that contact is dropped. The activity keeps the old address. A client keeps their own contact.
 * It is one update, and only of a lead still unsent, so an email being sent goes out before it or is stopped by it.
 */
async function adoptLead(lead: Business, fields: AcceptFields, by: string): Promise<Business> {
  if (lead.firstSentAt) return lead;
  const brief = lead.website || fields.website ? lead.brief : fields.about;
  const keepsContact = isClient(lead) || lead.email.toLowerCase() === fields.email.toLowerCase();
  const contact = keepsContact
    ? { ownerFirstName: lead.ownerFirstName || firstNameOf(fields.name) }
    : { email: fields.email, ownerFirstName: firstNameOf(fields.name), emailDraft: null };
  const [adopted] = await (await db())
    .update(businesses)
    .set({ source: "request", brief, priceArm: lead.priceArm ?? INBOUND_PRICE_ARM, ...contact, updatedAt: new Date() })
    .where(and(eq(businesses.id, lead.id), isNull(businesses.firstSentAt), notTest, isClient(lead) ? undefined : notAClient))
    .returning();
  if (adopted && !keepsContact) {
    await record(by, "changed the email address to the one that asked", { businessId: lead.id, detail: lead.email ? `${lead.email} → ${fields.email}` : fields.email });
  }
  return adopted ?? (await businessById(lead.id)) ?? lead;
}

const notAClient = and(isNull(businesses.paidAt), notInArray(businesses.stage, ["paid", "live"]));

async function openRequest(id: string): Promise<InboundRequest> {
  const request = await inboundById(id);
  if (!request) throw new InboundError("That request no longer exists.");
  if (request.status !== "open") throw new InboundError("Someone already dealt with this one.");
  return request;
}

type ClaimFields = Partial<InboundRequest> & { status: InboundStatus; decidedBy: string };

/**
 * Takes an open request in one statement: only the caller whose update finds it still open gets the row back,
 * so two clicks or two bot calls can never both go on to send or create anything.
 */
export async function claimOpenRequest(id: string, fields: ClaimFields, only: Partial<Pick<InboundRequest, "kind">> = {}): Promise<InboundRequest> {
  const [claimed] = await (await db())
    .update(inboundRequests)
    .set({ ...fields, decidedAt: new Date() })
    .where(and(eq(inboundRequests.id, id), eq(inboundRequests.status, "open"), only.kind ? eq(inboundRequests.kind, only.kind) : undefined))
    .returning();
  if (!claimed) throw new InboundError("Someone already dealt with this one.");
  return claimed;
}

/** Puts a claimed request back as it was, so a failed send or build can be tried again. */
export async function releaseClaim(before: InboundRequest) {
  const { status, decidedBy, decidedAt, kind, name, businessName, website, about, reason, sortedBy, sortedAt } = before;
  await (await db()).update(inboundRequests).set({ status, decidedBy, decidedAt, kind, name, businessName, website, about, reason, sortedBy, sortedAt }).where(eq(inboundRequests.id, before.id));
}

/** Runs the work a claim guards; if it throws, the request goes back to open and the error carries on. */
export async function withClaim<T>(before: InboundRequest, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    // The email may have gone out, so the request stays claimed and nobody sends it a second time.
    if (error instanceof SendOutcomeUnknown) throw error;
    await releaseClaim(before).catch((releaseError) => console.error("[inbound] release claim", releaseError));
    throw error;
  }
}

/** A founder answered the card an email raised, so Client care can answer that email. */
export async function handBackToClientCare(flagId: string) {
  await (await db())
    .update(inboundRequests)
    .set({ kind: "bot" })
    .where(and(eq(inboundRequests.flagId, flagId), eq(inboundRequests.status, "open"), eq(inboundRequests.kind, "founder")));
}

async function resolveClaimedFlag(request: InboundRequest, by: string) {
  if (!request.flagId) return;
  const [flag] = await (await db()).select().from(flags).where(eq(flags.id, request.flagId));
  const done = "Dealt with in the admin.";
  await resolveFlag(request.flagId, "closed", flag?.status === "answered" ? `${flag.note}\n\n${done}` : done, by);
}

/** The lead we already have for this business. No preview is built for one that opted out or is on the do-not-contact list, so a founder answers them. */
async function leadToAccept(fields: AcceptFields): Promise<Business | null> {
  const found = (await leadMatcher())(fields);
  if (found && isClient(found)) return found;
  const blocked = await blockedContacts();
  const optedOut = found ? turnedAway(found) || isBlocked(blocked, found) : false;
  if (optedOut || isBlocked(blocked, fields)) throw new InboundError(`${found?.businessName ?? fields.businessName} opted out before, so we can't build for them here. Answer them by email.`);
  return found;
}

/**
 * A business that was set aside asks us now, so it leaves Closed. One we emailed before, or are emailing now, is in a
 * conversation, and gets no cold follow-up at the old address. A client who cancelled stays: only a new plan brings
 * them back (clients/returningClient.ts).
 */
async function moveToAsked(lead: Business) {
  const database = await db();
  const move = (stage: Stage, only: SQL | undefined) =>
    database
      .update(businesses)
      .set({ stage, updatedAt: new Date() })
      .where(and(eq(businesses.id, lead.id), isNull(businesses.paidAt), only));
  await move("replied", and(isNotNull(businesses.firstSentAt), inArray(businesses.stage, ["preview_built", "sent", "clicked", "lost"])));
  await move(unsentStage(lead), and(isNull(businesses.firstSentAt), eq(businesses.stage, "lost")));
}

/**
 * One we emailed before keeps its address, because that email went there. What they asked goes into its conversation
 * instead, dated now, so it is the message that an answer goes to: the box to write in names the person who asked. A
 * founder answers it, because the bot would write in the old contact's thread. It counts as unverified: a form checks no
 * sender, and a request doesn't keep what Google said about an email.
 */
async function putInConversation(lead: Business, request: InboundRequest, fields: AcceptFields, by: string) {
  const now = new Date();
  await (await db())
    .insert(messages)
    .values({
      businessId: lead.id,
      mailboxId: request.mailboxId,
      direction: "in",
      kind: "inbound",
      gmailId: request.gmailId,
      threadId: request.threadId,
      headerMessageId: request.headerMessageId,
      fromAddress: fields.email,
      toAddress: STUDIO_INBOX,
      subject: request.subject || FORM_SUBJECT,
      body: request.body || fields.about || "Asked us for a website.",
      senderCheck: "unverified",
      attachments: request.attachments,
      at: now,
      readAt: now,
    })
    .onConflictDoNothing();
  await updateBusiness(lead.id, { founderAnswers: true });
  await record(by, "put their request in the conversation", { businessId: lead.id, detail: `Answers go to ${fields.email}` });
}

async function makeLeadWithPreview(request: InboundRequest, fields: AcceptFields, found: Business | null, by: string) {
  const lead = found ? await adoptLead(found, fields, by) : await createLead(fields, request);
  if (!lead.previewUrl) await requestPreview(lead, by);
  await moveToAsked(lead);
  if (lead.firstSentAt && !isClient(lead)) await putInConversation(lead, request, fields, by);
  return lead;
}

/** Makes the business a lead (or finds the one we have) and queues its preview. */
export async function acceptRequest(id: string, fields: AcceptFields, by: string): Promise<Business> {
  const request = await openRequest(id);
  if (!fields.website && !fields.about.trim()) throw new InboundError("Add their website, or what they told us about the business, so the builder has something to work from.");
  const found = await leadToAccept(fields);
  await claimOpenRequest(id, { ...fields, kind: "request", status: "accepted", decidedBy: by });
  const lead = await withClaim(request, () => makeLeadWithPreview(request, fields, found, by));
  await (await db()).update(inboundRequests).set({ businessId: lead.id }).where(eq(inboundRequests.id, id));
  await resolveClaimedFlag(request, by);
  await record(by, "accepted a website request", { businessId: lead.id, detail: found ? "matched a lead we already had" : "" });
  return lead;
}

const FORM_SUBJECT = "Your website request";

async function sendFromStudio(request: InboundRequest, body: string) {
  const subject = request.subject ? replySubject(request.subject) : FORM_SUBJECT;
  return deliver(
    (from) => ({
      from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" },
      to: request.email,
      subject,
      body,
      html: htmlFor(body),
      threadId: request.threadId,
      inReplyTo: request.headerMessageId || null,
    }),
    await studioMailboxId(),
  );
}

/** Answers the person from hello@defect.tech, in their own thread when they emailed. */
export async function replyToRequest(request: InboundRequest, body: string, by: string) {
  await sendFromStudio(request, body);
  await (await db()).update(inboundRequests).set({ replyBody: body, repliedBy: by, repliedAt: new Date() }).where(eq(inboundRequests.id, request.id));
  await record(by, "answered an email to hello@", { detail: `${request.subject || FORM_SUBJECT} → ${request.email}` });
}

/** A founder writes back and leaves the request open, to decide on it later. */
export async function answerRequest(id: string, reply: string, by: string) {
  await replyToRequest(await openRequest(id), reply, by);
}

export async function declineRequest(id: string, reply: string, by: string) {
  const request = await openRequest(id);
  await claimOpenRequest(id, { status: "declined", decidedBy: by });
  if (reply) await withClaim(request, () => replyToRequest(request, reply, by));
  await resolveClaimedFlag(request, by);
  await record(by, "turned down a website request", { detail: request.businessName || request.email });
}

/** A founder answered an email that needed them, or decided it needs no answer. */
export async function closeRequest(id: string, reply: string, by: string) {
  const request = await openRequest(id);
  await claimOpenRequest(id, { status: reply ? "answered" : "closed", decidedBy: by });
  if (reply) await withClaim(request, () => replyToRequest(request, reply, by));
  await resolveClaimedFlag(request, by);
}

/** A founder sorts an email by hand, or moves one the bot sorted wrongly. Only requests reopen. */
export async function resortRequest(id: string, kind: Extract<InboundKind, "request" | "ignore">, by: string) {
  const request = await inboundById(id);
  if (!request || request.status === "accepted") throw new InboundError("That one can't be moved any more.");
  const status = kind === "request" ? "open" : "closed";
  await (await db()).update(inboundRequests).set({ kind, status, sortedBy: by, sortedAt: new Date() }).where(eq(inboundRequests.id, id));
  await record(by, kind === "request" ? "marked an email as a website request" : "ignored an email to hello@", { detail: request.subject || request.email });
}

