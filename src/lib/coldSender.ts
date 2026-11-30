/** The studio's own domain. hello@ and every other inbox on it or its subdomains is never a cold sender. */
export const STUDIO_DOMAIN = "defect.tech";

const CONNECTIONS = "Settings > Connections";

export type ColdMailbox = { id: string; email: string; isSender: boolean };

export type ColdSenderChoice<M extends ColdMailbox> = { mailbox: M; problem?: never } | { mailbox?: never; problem: string };

export function isStudioAddress(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  return domain === STUDIO_DOMAIN || domain.endsWith(`.${STUDIO_DOMAIN}`);
}

const studioRefusal = (email: string) => `${email} is on ${STUDIO_DOMAIN}, and cold email never goes out from ${STUDIO_DOMAIN}.`;

function markedSender<M extends ColdMailbox>(mailboxes: M[]): ColdSenderChoice<M> {
  const sender = mailboxes.find((mailbox) => mailbox.isSender);
  if (!sender) return { problem: `No inbox is marked as the cold-email sender. Mark your cold-email inbox in ${CONNECTIONS}.` };
  if (isStudioAddress(sender.email)) return { problem: `${studioRefusal(sender.email)} Mark your cold-email inbox as the sender in ${CONNECTIONS}.` };
  return { mailbox: sender };
}

function threadSender<M extends ColdMailbox>(mailboxes: M[], threadMailboxId: string): ColdSenderChoice<M> {
  const mailbox = mailboxes.find((candidate) => candidate.id === threadMailboxId);
  if (!mailbox) return { problem: `The inbox the first email went from isn't connected anymore. Connect it again in ${CONNECTIONS} to send the follow-up.` };
  if (isStudioAddress(mailbox.email)) return { problem: `The first email went from ${mailbox.email}. ${studioRefusal(mailbox.email)} Skip this follow-up.` };
  return { mailbox };
}

/**
 * The inbox a cold email goes out from: the thread's own inbox for a follow-up, otherwise the one a founder marked as
 * the sender. Never an inbox on defect.tech, and never a fallback to whichever inbox happens to be connected.
 */
export function coldSenderFor<M extends ColdMailbox>(mailboxes: M[], threadMailboxId?: string | null): ColdSenderChoice<M> {
  return threadMailboxId ? threadSender(mailboxes, threadMailboxId) : markedSender(mailboxes);
}
