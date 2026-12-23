import "server-only";
import { and, asc, isNotNull, ne } from "drizzle-orm";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";

/** Each lowercased address we have emailed, with the lead that got our first email there. */
export type EmailedAddresses = Map<string, { id: string; sentAt: Date }>;

export async function emailedAddresses(): Promise<EmailedAddresses> {
  const rows = await (await db())
    .select({ id: businesses.id, email: businesses.email, sentAt: businesses.firstSentAt })
    .from(businesses)
    .where(and(isNotNull(businesses.firstSentAt), ne(businesses.email, "")))
    .orderBy(asc(businesses.firstSentAt));
  const emailed: EmailedAddresses = new Map();
  for (const { id, email, sentAt } of rows) {
    const address = email.toLowerCase();
    if (!emailed.has(address)) emailed.set(address, { id, sentAt: sentAt! });
  }
  return emailed;
}

export const EMAILED_FOR_ANOTHER = "already got our email for another business, so it can't get another.";

/** Whether this address heard from us about some other lead before it heard from us about this one. */
export function emailedForAnother(address: string, lead: Pick<Business, "id" | "firstSentAt">, emailed: EmailedAddresses): boolean {
  const first = emailed.get(address.toLowerCase());
  if (!first || first.id === lead.id) return false;
  return !lead.firstSentAt || first.sentAt < lead.firstSentAt;
}
