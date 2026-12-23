import "server-only";
import { asClause, buildersPhrase, fillTemplate, offerSentence, bracesIn, type OutreachSettings, type TemplateValues } from "@/lib/emailTemplate";
import { nameProblem, nameProblemFix } from "@/lib/businessName";
import { coldSenderFor, type ColdMailbox } from "@/lib/coldSender";
import { replySubject } from "@/lib/emailLinks";
import type { Business } from "../db/schema";
import { env } from "../env";
import { isBlocked } from "../leads/contactKeys";
import { EMAILED_FOR_ANOTHER, emailedForAnother, type EmailedAddresses } from "./emailed";

/** first and follow_up are cold email; requested goes to a business that asked us, from hello@defect.tech. */
export type EmailKind = "first" | "follow_up" | "requested";

/** The email thread a business asked us in, so the request email answers it there. */
export type RequestThread = { threadId: string | null; headerMessageId: string; subject: string };

/** Cold email links to its own host (OUTREACH_URL), so those links stay off defect.tech. */
export const linkBaseFor = (kind: EmailKind) => (kind === "requested" ? env.siteUrl() : env.outreachUrl());

export function previewLink(business: Business, base = env.siteUrl()) {
  return new URL(`/p/${business.linkCode}`, base).toString();
}

/** Where an owner who wants to go ahead learns how it works and signs up: the video, what's included and checkout. */
/** Where an owner books a call with us. It forwards to the booking page set in Settings > Automation. */
export function callLink() {
  return new URL("/call", env.siteUrl()).toString();
}

export function welcomeLink(business: Business) {
  return new URL(`/welcome/${business.linkCode}`, env.siteUrl()).toString();
}

export function templateValues(business: Business, settings: OutreachSettings, problem = business.emailProblem, kind: EmailKind = "first"): TemplateValues {
  return {
    first_name: business.ownerFirstName || "there",
    business: business.businessName,
    problem: asClause(problem || business.problemSummary),
    link: previewLink(business, linkBaseFor(kind)),
    price: business.priceArm ? String(business.priceArm) : "{price}",
    offer: offerSentence(business.priceArm),
    builders: buildersPhrase(business.platform),
    sender: settings.senderName,
    address: settings.mailingAddress || "{address}",
  };
}

const TEMPLATE: Record<EmailKind, (settings: OutreachSettings) => string> = {
  first: (settings) => settings.firstEmail,
  follow_up: (settings) => settings.followUp,
  requested: (settings) => settings.requestEmail,
};

export const templateFor = (kind: EmailKind, settings: OutreachSettings) => TEMPLATE[kind](settings);

/** Only a business that asked us (the form or an email to hello@) gets the request email; every other lead gets the cold one. */
export const firstKindFor = (business: Pick<Business, "source">): EmailKind => (business.source === "request" ? "requested" : "first");

export function composeBody(kind: EmailKind, business: Business, settings: OutreachSettings, problem?: string) {
  return fillTemplate(templateFor(kind, settings), templateValues(business, settings, problem, kind));
}

export function composeSubject(kind: EmailKind, business: Business, settings: OutreachSettings, firstSubject = "", thread: RequestThread | null = null) {
  if (kind === "follow_up" && firstSubject) return replySubject(firstSubject);
  if (kind === "requested") return thread?.subject ? replySubject(thread.subject) : fillTemplate(settings.requestSubject, templateValues(business, settings, undefined, kind));
  return fillTemplate(settings.subject, templateValues(business, settings, undefined, kind));
}

/**
 * Who can't be emailed (opted-out addresses and domains), who was emailed already, and the connected inboxes a cold email
 * could go out from (null on a laptop with no inbox, where mail is only recorded).
 */
export type SendContext = { blocked: Set<string>; emailed: EmailedAddresses; mailboxes: ColdMailbox[] | null };

/** fixedByEditing marks what the founder covers by writing the email themselves: the address and the problem line. */
type Check = { failed: (b: Business, s: OutreachSettings, context: SendContext) => boolean; fix: string; coldOnly?: boolean; fixedByEditing?: boolean; setup?: boolean };

/** Reasons an email can't go yet, each written as what to do about it. */
const CHECKS: Check[] = [
  { failed: (b) => !b.email, fix: "Add an email address for this business.", fixedByEditing: true },
  { failed: (b, _s, { blocked }) => isBlocked(blocked, b), fix: "This business opted out, so it can't be emailed." },
  { failed: (b) => Boolean(b.bouncedEmail) && b.email.toLowerCase() === b.bouncedEmail, fix: "This address bounced. Change the email address first." },
  { failed: (b, _s, { emailed }) => emailedForAnother(b.email, b, emailed), fix: `This address ${EMAILED_FOR_ANOTHER}`, coldOnly: true },
  { failed: (b) => !b.previewUrl, fix: "Build and deploy the preview first." },
  { failed: (b) => Boolean(b.previewGoneAt), fix: "This preview is gone from Vercel. Rebuild it, and the email can go out once the new one is built." },
  { failed: (b) => !b.priceArm, fix: "Pick $59 or $79 for this lead." },
  { failed: (b) => !(b.emailProblem || b.problemSummary), fix: "Write the problem line.", coldOnly: true, fixedByEditing: true },
  { failed: (_b, s) => !s.mailingAddress, fix: "Add the mailing address in Settings > Emails.", setup: true },
  { failed: (_b, s) => !s.senderName, fix: "Add the sender's name in Settings > Emails.", coldOnly: true, setup: true },
];

const OPT_OUT_NOTICE = /no thanks|unsubscribe|opt out/i;

/** CAN-SPAM: every sales email carries the sender's postal address and says how to stop the emails. */
const BODY_CHECKS: { failed: (body: string, s: OutreachSettings) => boolean; fix: string }[] = [
  { failed: (body, s) => Boolean(s.mailingAddress.trim()) && !body.includes(s.mailingAddress.trim()), fix: "Put the mailing address back in the email. The law requires it in every sales email." },
  { failed: (body) => !OPT_OUT_NOTICE.test(body), fix: 'Say how to stop the emails, such as: Not interested? Reply "no thanks" and we won\'t email again.' },
];

type CheckOptions = { kind?: EmailKind; edited?: boolean; subject?: string };

const applies = (check: Check, { kind = "first", edited = false }: CheckOptions) => !(kind === "requested" && check.coldOnly) && !(edited && check.fixedByEditing);

/** Why no inbox may send this cold email, or null when one may. A request email goes from hello@ and needs none. */
function coldSenderProblem(business: Business, { mailboxes }: SendContext, kind: EmailKind): string | null {
  if (kind === "requested" || !mailboxes) return null;
  return coldSenderFor(mailboxes, kind === "follow_up" ? business.mailboxId : null).problem ?? null;
}

/**
 * Why the business's name can't go in an email: it is a placeholder, or nobody has vouched for it before the first email.
 * A follow-up repeats a name already sent, and a founder who writes the email themselves has read the name.
 */
export function businessNameProblem(business: Business, { kind = "first", edited = false }: CheckOptions = {}): string | null {
  const problem = nameProblem(business.businessName, business);
  if (problem) return nameProblemFix(business.businessName, problem);
  if (kind === "follow_up" || edited || business.nameConfirmedBy) return null;
  return `Check that "${business.businessName}" is the business's real name, then confirm it in Details. No build or founder has confirmed it yet.`;
}

/** A real-looking name that nobody has vouched for yet, before the first email that would carry it. */
export const needsNameConfirmation = (business: Business, kind: EmailKind) => kind !== "follow_up" && !business.nameConfirmedBy && !nameProblem(business.businessName, business);

/** The reasons that only Settings can clear, which a page shows once above its cards. */
export function emailSetupProblems(settings: OutreachSettings): string[] {
  return CHECKS.filter((check) => check.setup && check.failed({} as Business, settings, {} as SendContext)).map((check) => check.fix);
}

export function failingChecks(business: Business, settings: OutreachSettings, context: SendContext, options: CheckOptions = {}): string[] {
  const failing = CHECKS.filter((check) => applies(check, options) && check.failed(business, settings, context)).map((check) => check.fix);
  const dynamic = [businessNameProblem(business, options), coldSenderProblem(business, context, options.kind ?? "first")];
  return [...failing, ...dynamic.filter((problem): problem is string => Boolean(problem))];
}

/**
 * The email exists to show the preview, so its link has to be in it. With no preview yet, that check already stops it.
 * A draft saved before the cold email host was set keeps its site link, which still opens the preview.
 */
const lostPreviewLink = (business: Business, body: string, kind: EmailKind) =>
  Boolean(business.previewUrl) && ![previewLink(business), previewLink(business, linkBaseFor(kind))].some((link) => body.includes(link));

export function blockers(business: Business, settings: OutreachSettings, context: SendContext, body: string, options: CheckOptions = {}): string[] {
  const failing = [...failingChecks(business, settings, context, options), ...BODY_CHECKS.filter((check) => check.failed(body, settings)).map((check) => check.fix)];
  if (lostPreviewLink(business, body, options.kind ?? "first")) failing.push("Put the preview link back in the email.");
  // A missing address or price leaves its variable behind, and has its own reason above.
  const leftovers = failing.length === 0 ? bracesIn(`${options.subject ?? ""}\n${body}`) : [];
  if (leftovers.length > 0) failing.push(`The email has an unfilled variable: ${leftovers.join(", ")}`);
  return failing;
}
