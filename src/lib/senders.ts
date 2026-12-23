/** Stored as a message's sentBy when the mail sync finds it in Gmail's Sent folder rather than the admin's outbox. */
export const SENT_FROM_GMAIL = "gmail";

/** A message's sentBy when Gmail never answered the send, so it may or may not have gone out. */
export const SENT_UNCONFIRMED = "not confirmed";

/** The inbox clients and businesses that asked us hear from, never a cold-email domain. */
export const STUDIO_INBOX = "hello@defect.tech";
/** The studio inbox writes as the team; founders' names are for cold email only. */
export const STUDIO_NAME = "Defect Technologies";

/** Who sent one of our emails: a founder's name, or Gmail when a bot or a person sent it there directly. */
export function senderName(sentBy: string): string {
  if (sentBy === SENT_FROM_GMAIL) return "Gmail";
  return sentBy ? sentBy.split("@")[0] : "Us";
}

export function sentByLine(sentBy: string): string {
  if (sentBy === SENT_UNCONFIRMED) return "Us, not confirmed by Gmail";
  if (sentBy === SENT_FROM_GMAIL) return "Us, sent from Gmail";
  return sentBy ? `Us, sent by ${senderName(sentBy)}` : "Us";
}
