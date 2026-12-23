import "server-only";
import { coldSenderFor } from "@/lib/coldSender";
import { STUDIO_INBOX } from "@/lib/senders";
import { isClient, type Stage } from "@/lib/stages";
import { theirLatest } from "@/lib/theirLatest";
import type { Mailbox, Message } from "../db/schema";

export type RoutedLead = { stage: Stage; paidAt: Date | null; source: string; email: string; mailboxId: string | null; threadId: string | null };
type Answered = Pick<Message, "direction" | "kind" | "fromAddress" | "toAddress" | "mailboxId" | "threadId" | "headerMessageId">;
type Inbox = Pick<Mailbox, "id" | "email" | "isSender">;

/** The message a reply answers: the last one they wrote, or else our own last one. */
export function answeredMessage<M extends Answered>(thread: M[]): M | null {
  return theirLatest(thread) ?? thread.findLast((message) => message.kind !== "automatic") ?? null;
}

export function answerAddress(lead: Pick<RoutedLead, "email">, message: Answered | null): string {
  const address = message?.direction === "in" ? message.fromAddress : message?.toAddress;
  return address || lead.email;
}

export const answersAsStudio = (lead: Pick<RoutedLead, "stage" | "paidAt" | "source">) => isClient(lead) || lead.source === "request";

/** The inbox that received their message. The cold inbox forwards a copy to hello@, so the address it was sent to comes first. */
function receivingInbox<M extends Inbox>(message: Answered, mailboxes: M[]): M | undefined {
  if (message.direction !== "in") return undefined;
  const addressed = message.toAddress.toLowerCase().split(/[\s,<>]+/);
  return mailboxes.find((mailbox) => addressed.includes(mailbox.email.toLowerCase()));
}

function answeringInbox<M extends Inbox>(lead: RoutedLead, message: Answered | null, mailboxes: M[]): M | null {
  if (answersAsStudio(lead)) return mailboxes.find((mailbox) => mailbox.email.toLowerCase() === STUDIO_INBOX) ?? null;
  const byId = (id: string | null | undefined) => mailboxes.find((mailbox) => mailbox.id === id);
  if (!message && !lead.mailboxId) return coldSenderFor(mailboxes).mailbox ?? null;
  const received = message ? (receivingInbox(message, mailboxes) ?? byId(message.mailboxId)) : undefined;
  return received ?? byId(lead.mailboxId) ?? null;
}

/** A Gmail thread exists only in the inbox that holds it. Without a message to answer, that is the lead's first thread. */
function threadIn(mailbox: Inbox | null, lead: RoutedLead, message: Answered | null): string | null {
  const holder = message ?? lead;
  return holder.mailboxId === (mailbox?.id ?? null) ? holder.threadId : null;
}

/** Which inbox a reply goes from, and how it joins their thread. A conversation never moves to some other inbox. */
export function answerRoute<M extends Inbox>(lead: RoutedLead, message: Answered | null, mailboxes: M[]) {
  const mailbox = answeringInbox(lead, message, mailboxes);
  return {
    mailbox,
    asStudio: mailbox?.email.toLowerCase() === STUDIO_INBOX || answersAsStudio(lead),
    threadId: threadIn(mailbox, lead, message),
    inReplyTo: message?.headerMessageId || null,
  };
}

/** Everything a reply from the admin needs: what it answers, who it goes to and which inbox sends it. */
export function replyPlan<M extends Inbox>(lead: RoutedLead, thread: Answered[], mailboxes: M[]) {
  const answered = answeredMessage(thread);
  return { to: answerAddress(lead, answered), ...answerRoute(lead, answered, mailboxes) };
}
