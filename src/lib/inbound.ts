/**
 * Inbound requests: people who ask us for a website through the form on defect.tech, calls held for review,
 * and emails to hello@defect.tech from addresses that match no lead.
 */
export const INBOUND_SOURCES = ["form", "email", "call"] as const;
export type InboundSource = (typeof INBOUND_SOURCES)[number];

/**
 * What an email is, as the Client care bot sorts it. Form submissions are always requests.
 * - request: someone asking us to build them a website. A founder approves it first.
 * - founder: needs a founder's answer, so it becomes a card in the review queue.
 * - bot: a question the Client care bot can answer itself.
 * - ignore: spam, newsletters, receipts and notifications.
 * - held: a form the site would not act on by itself. Only founders see it.
 */
export const INBOUND_KINDS = ["unsorted", "request", "founder", "bot", "ignore", "held"] as const;
export type InboundKind = (typeof INBOUND_KINDS)[number];

/** The kinds a bot may read or act on. */
export const BOT_KINDS = INBOUND_KINDS.filter((kind) => kind !== "held");

/** Kinds the bot may sort an email into. */
/** A founder answered the card this email raised, which moved it to Client care, and nobody has replied yet. */
export const awaitsReplyAfterAnswer = (request: { kind: string; flagId: string | null }) => request.kind === "bot" && request.flagId !== null;

export const SORTED_KINDS = ["request", "founder", "bot", "ignore"] as const;
export type SortedKind = (typeof SORTED_KINDS)[number];

export const INBOUND_KIND_LABEL: Record<InboundKind, string> = {
  unsorted: "Not sorted yet",
  request: "Website request",
  founder: "Needs a founder",
  bot: "Answered by Client care",
  ignore: "Ignored",
  held: "Held for review",
};

/** open: still waiting on someone. accepted: a lead was made and a preview queued. */
export const INBOUND_STATUSES = ["open", "accepted", "declined", "answered", "closed"] as const;
export type InboundStatus = (typeof INBOUND_STATUSES)[number];

export const INBOUND_STATUS_LABEL: Record<InboundStatus, string> = {
  open: "Open",
  accepted: "Preview queued",
  declined: "Turned down",
  answered: "Answered",
  closed: "Closed",
};

/** The price on defect.tech's home page, which is what someone who asked us has seen. */
export const INBOUND_PRICE_ARM = 59;

export const ABOUT_LIMIT = 4000;

/** Senders that are programs: a no-reply address anywhere in the name, a mail system, or a DMARC report. */
const AUTOMATIC_SENDER = /^[^@]*(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|dmarc)[^@]*@/i;

/** A DMARC aggregate report, whatever address it comes from. */
const AUTOMATIC_SUBJECT = /^(?:\[preview\]\s*)?report domain:/i;

/**
 * Mail no person wrote and no person needs to answer: reports, receipts and offers from a no-reply address. It is
 * never recorded as a request, and one recorded before this rule never shows in Inbox.
 */
export function isAutomaticMail(mail: { from: string; subject?: string }): boolean {
  return AUTOMATIC_SENDER.test(mail.from.trim()) || AUTOMATIC_SUBJECT.test((mail.subject ?? "").trim());
}

/** How much of a message the inbox list carries: more than its two lines can show. */
export const PREVIEW_LENGTH = 200;
