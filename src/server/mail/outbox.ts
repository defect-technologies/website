import "server-only";
import { randomUUID } from "node:crypto";
import { asc, desc } from "drizzle-orm";
import { db } from "../db/client";
import { mailboxes, type Mailbox } from "../db/schema";
import { coldSenderFor } from "@/lib/coldSender";
import { devShortcutsEnabled } from "../env";
import { sendEmail, type SentEmail } from "./gmail";
import type { OutgoingEmail } from "./mime";

export class NoSendingInbox extends Error {
  constructor() {
    super("No sending inbox is connected. Connect it in Settings > Connections, then try again.");
  }
}

export async function connectedMailboxes(): Promise<Mailbox[]> {
  return (await db()).select().from(mailboxes).orderBy(desc(mailboxes.isSender), asc(mailboxes.connectedAt));
}

/** The inbox a thread started in, or else the one marked as the sender. */
export async function sendingMailbox(preferredId?: string | null): Promise<Mailbox | null> {
  const all = await connectedMailboxes();
  return all.find((mailbox) => mailbox.id === preferredId) ?? all[0] ?? null;
}

/** On a laptop with the dev shortcut on and no inbox connected, mail is recorded but goes nowhere. */
function devDelivery(email: OutgoingEmail): SentEmail {
  const id = randomUUID();
  return { gmailId: `dev-${id}`, threadId: email.threadId ?? `dev-thread-${id}`, headerMessageId: `<${id}@dev.localhost>` };
}

export type Delivery = SentEmail & { mailbox: Mailbox | null };

type Composer = (from: Mailbox | null) => OutgoingEmail;

async function deliverFrom(mailbox: Mailbox | null, compose: Composer): Promise<Delivery & { email: OutgoingEmail }> {
  if (!mailbox && !devShortcutsEnabled) throw new NoSendingInbox();
  const email = compose(mailbox);
  const sent = mailbox ? await sendEmail(mailbox, email) : devDelivery(email);
  return { ...sent, mailbox, email };
}

/** Sends from this inbox and no other, because the inbox that holds a thread is the one that answers it. */
export function deliverExactly(compose: Composer, mailbox: Mailbox | null): Promise<Delivery & { email: OutgoingEmail }> {
  return deliverFrom(mailbox, compose);
}

export async function deliver(compose: Composer, preferredMailboxId?: string | null): Promise<Delivery & { email: OutgoingEmail }> {
  return deliverFrom(await sendingMailbox(preferredMailboxId), compose);
}

export class NoColdSender extends Error {}

/**
 * The inboxes a cold email may go out from, or null on a laptop with the dev shortcut on and no inbox connected,
 * where mail is only recorded.
 */
export async function coldMailboxes(): Promise<Mailbox[] | null> {
  const all = await connectedMailboxes();
  return all.length === 0 && devShortcutsEnabled ? null : all;
}

/** Sends a cold email from the marked cold sender, or the follow-up's own thread inbox. It never falls back to another inbox. */
export async function deliverCold(compose: Composer, threadMailboxId?: string | null): Promise<Delivery & { email: OutgoingEmail }> {
  const mailboxes = await coldMailboxes();
  if (!mailboxes) return deliverFrom(null, compose);
  const { mailbox, problem } = coldSenderFor(mailboxes, threadMailboxId);
  if (!mailbox) throw new NoColdSender(problem);
  return deliverFrom(mailbox, compose);
}
