import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/client";
import { businesses, messages } from "../db/schema";
import { askFounder, cardName } from "../mail/founderCards";

const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** A handful of bounces from a few sends says nothing yet, so it takes this many and this share (cold-email-setup.md). */
const FEWEST_BOUNCES = 3;
const MOST_BOUNCE_SHARE = 0.02;

/** Whether so many first emails of the last 14 days bounced that sending more would hurt the sending domain. */
export async function tooManyBounces(now = new Date()): Promise<boolean> {
  const [{ sent, bounced }] = await (await db())
    .select({
      sent: sql<number>`count(*)::int`,
      bounced: sql<number>`count(*) filter (where ${businesses.bouncedEmail} <> '')::int`,
    })
    .from(messages)
    .innerJoin(businesses, eq(businesses.id, messages.businessId))
    .where(and(eq(messages.kind, "first"), gte(messages.at, new Date(now.getTime() - WINDOW_MS))));
  return bounced >= FEWEST_BOUNCES && bounced > sent * MOST_BOUNCE_SHARE;
}

export async function askAboutBounce(business: { id: string; businessName: string }, address: string) {
  const paused = await tooManyBounces();
  await askFounder(business, {
    headline: `An email to ${cardName(business)} bounced`,
    ask: paused ? "Automatic sending is paused. Check the addresses." : "Put a working address on their page, or set them aside.",
    details: `Email to ${address} could not be delivered.`,
    topic: "email-quality",
    urgent: paused,
  });
}
