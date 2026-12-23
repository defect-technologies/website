import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { isAutomaticMail } from "@/lib/inbound";
import { optOutReading, type OptOutReading } from "@/lib/replyText";
import { isClient, stagesBefore } from "@/lib/stages";
import { record } from "../activity";
import { db } from "../db/client";
import { messages, type Business } from "../db/schema";
import { advanceStage, optOut, updateBusiness } from "../leads/businesses";
import { askAboutBounce } from "../outreach/bounces";
import { askFounder, cardName } from "./founderCards";
import type { IncomingEmail } from "./gmail";
import type { AutomaticKind } from "./mailHeaders";
import { tellFoundersIfTheirs } from "./replyAlert";

export type Lead = Pick<
  Business,
  "id" | "slug" | "founderAnswers" | "businessName" | "email" | "ownerEmail" | "website" | "placeId" | "stage" | "source" | "paidAt" | "firstSentAt" | "repliedAt" | "lastContactAt" | "bouncedEmail" | "reportStoppedAt"
>;

const addressesOf = (business: Lead) => [business.email, business.ownerEmail].filter(Boolean).map((address) => address.toLowerCase());

/** The headers say so, or it comes from a program's address that isn't one the business gave us. */
export function automaticOf(email: IncomingEmail, business: Lead): AutomaticKind {
  if (email.automatic) return email.automatic;
  return !addressesOf(business).includes(email.from) && isAutomaticMail({ from: email.from, subject: email.subject }) ? "auto" : "";
}

/** The delivery report names who it failed for, or else it answers our newest email in that thread. */
async function failedRecipients(business: Lead, email: IncomingEmail): Promise<string[]> {
  if (email.failedRecipient) return [email.failedRecipient];
  const [ours] = await (await db())
    .select({ to: messages.toAddress })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.direction, "out"), eq(messages.threadId, email.threadId)))
    .orderBy(desc(messages.at))
    .limit(1);
  return (ours?.to ?? "").toLowerCase().split(",").map((address) => address.trim());
}

async function noteBounce(business: Lead, email: IncomingEmail) {
  const failed = (await failedRecipients(business, email)).find((address) => addressesOf(business).includes(address));
  if (!failed) return;
  await updateBusiness(business.id, { bouncedEmail: failed });
  await askAboutBounce(business, failed);
}

export async function noteAutomatic(business: Lead, email: IncomingEmail, kind: Exclude<AutomaticKind, "">) {
  if (kind === "bounce") await noteBounce(business, email);
  await record("mail sync", kind === "bounce" ? "bounce received" : "automatic reply received", { businessId: business.id, detail: email.from });
}

const isProspect = (business: Lead) => !isClient(business) && [...stagesBefore("paid"), "lost"].includes(business.stage);

/** "No thanks" ends it: the business and the address they wrote from go on the do-not-contact list, as the bots' opt-out does. */
async function optOutByReply(business: Lead, email: IncomingEmail) {
  await optOut(business, `Replied "${email.body.slice(0, 80).trim()}"`, [{ email: email.from }]);
  await record("mail sync", "opted out by reply", { businessId: business.id, detail: email.from });
}

const quoteOf = (email: IncomingEmail) => `${email.from} wrote: ${email.body.slice(0, 300).trim()}`;

/** A client who writes "unsubscribe" means the monthly report, not their plan. */
async function stopReport(business: Lead, email: IncomingEmail) {
  await updateBusiness(business.id, { reportStoppedAt: business.reportStoppedAt ?? email.at });
  await askFounder(business, {
    headline: `${cardName(business)} asked to stop the monthly report`,
    ask: "Reply to confirm. Turn it back on from their page if they meant something else.",
    details: quoteOf(email),
    topic: "stop-request",
  });
}

type Wish = (business: Lead, email: IncomingEmail) => Promise<void>;

const PROSPECT_WISHES: Partial<Record<OptOutReading, Wish>> = {
  opt_out: optOutByReply,
  doubt: (business, email) =>
    askFounder(business, { headline: `Is ${cardName(business)} asking us to stop?`, ask: "Read their email. Mark them opted out if they are.", details: quoteOf(email), topic: "stop-request" }),
};

const CLIENT_WISHES: Partial<Record<OptOutReading, Wish>> = {
  opt_out: stopReport,
  doubt: (business, email) =>
    askFounder(business, { headline: `Check ${cardName(business)}'s email, they may want something stopped`, ask: "Read their email and answer it.", details: quoteOf(email), topic: "stop-request" }),
};

function wishFor(business: Lead, reading: OptOutReading): Wish | undefined {
  if (isClient(business)) return CLIENT_WISHES[reading];
  return isProspect(business) ? PROSPECT_WISHES[reading] : undefined;
}

/** Stages where no bot's flow is waiting for their mail, so a founder has to read it. */
const NOBODY_WAITS: Lead["stage"][] = ["new", "preview_built", "lost", "opted_out"];

async function tellFounderSomeoneWrote(business: Lead, email: IncomingEmail, reading: OptOutReading) {
  const askedAgainToStop = business.stage === "opted_out" && reading !== "none";
  if (askedAgainToStop || !NOBODY_WAITS.includes(business.stage)) return;
  await askFounder(business, {
    headline: `${cardName(business)} wrote to us`,
    ask: "Read it in Inbox and answer. If they opted out, answer from Gmail only if they asked to hear from us.",
    details: quoteOf(email),
  });
}

const answersOurEmail = (business: Lead) => Boolean(business.firstSentAt) || business.stage === "sent" || business.stage === "clicked";

/** A reply moves the lead on only when we had emailed them: someone we never wrote to stays in their queue. */
async function markReplied(business: Lead, email: IncomingEmail, reading: OptOutReading) {
  if (!answersOurEmail(business)) return;
  await updateBusiness(business.id, { repliedAt: business.repliedAt ?? email.at });
  await advanceStage(business.id, "replied");
  await record("mail sync", "reply received", { businessId: business.id, detail: reading === "doubt" ? "looks like an opt-out" : email.from });
}

/** Safe to run again on the same message: the sync repeats it when the message could not be saved afterwards. */
export async function noteReply(business: Lead, email: IncomingEmail) {
  await updateBusiness(business.id, { lastContactAt: email.at });
  const reading = optOutReading(email.body);
  const wish = wishFor(business, reading);
  await markReplied(business, email, reading);
  if (wish) return wish(business, email);
  if (NOBODY_WAITS.includes(business.stage)) return tellFounderSomeoneWrote(business, email, reading);
  await tellFoundersIfTheirs(business, email);
}
