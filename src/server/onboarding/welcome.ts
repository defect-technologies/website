import "server-only";
import { and, eq } from "drizzle-orm";
import { record } from "../activity";
import { db } from "../db/client";
import { messages, type Business } from "../db/schema";
import { env } from "../env";
import { monthlyPriceOf } from "../leads/priceArm";
import { connectedMailboxes, deliver } from "../mail/outbox";
import { TEAM_SIGNATURE_TEXT, withTeamSignatureHtml } from "../mail/teamSignature";

const SUBJECT = "Welcome to Defect Technologies";
/** Clients hear from the studio inbox, never from a cold-email domain. */
export const STUDIO_INBOX = "hello@defect.tech";
/** The studio inbox writes as the team; founders' names are for cold email only. */
export const STUDIO_NAME = "Defect Technologies";

export async function studioMailboxId() {
  const studio = (await connectedMailboxes()).find((mailbox) => mailbox.email.toLowerCase() === STUDIO_INBOX);
  if (!studio) throw new Error(`${STUDIO_INBOX} isn't connected in Settings > Connections.`);
  return studio.id;
}

/** The plan's terms, as the checkout page said them: the price, that it renews each month, and how to cancel. */
function planTerms(business: Business) {
  const billing = new URL("/portal/billing", env.siteUrl()).toString();
  return `Your plan is $${monthlyPriceOf(business)} a month and renews every month until you cancel. You can cancel online anytime from Billing in your portal: ${billing}`;
}

function welcomeBody(business: Business) {
  const portal = new URL(`/portal/sign-in?site=${encodeURIComponent(business.slug)}`, env.siteUrl()).toString();
  return [
    `Hi ${business.ownerFirstName || "there"},`,
    "",
    `Thank you for signing up! We're so happy to have ${business.businessName} with us.`,
    "",
    `Your portal is ready: ${portal}`,
    "",
    "Sign in with this email address to see each step to putting your new website live, including connecting your domain. It's also where you'll manage your plan.",
    "",
    planTerms(business),
    "",
    "Someone from the Defect Technologies team will email you soon about anything you'd like changed.",
    "",
    "Warmly,",
    "",
    ...TEAM_SIGNATURE_TEXT,
  ].join("\n");
}

async function alreadyWelcomed(business: Business) {
  const [sent] = await (await db())
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.kind, "welcome")))
    .limit(1);
  return Boolean(sent);
}

/**
 * Sent once, right after Stripe reports the checkout, and never again for a business that has the email on record.
 * It always comes from the studio inbox, where the Onboarding bot follows up. A failure is thrown to the payment's
 * follow-ups, which flag it for the founders, and the next sync tries again.
 */
export async function sendWelcome(business: Business, to: string) {
  if (await alreadyWelcomed(business)) return;
  const body = welcomeBody(business);
  try {
    const delivery = await deliver(
      (from) => ({ from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" }, to, subject: SUBJECT, body, html: withTeamSignatureHtml(body) }),
      await studioMailboxId(),
    );
    await (await db()).insert(messages).values({
      businessId: business.id,
      mailboxId: delivery.mailbox?.id ?? null,
      direction: "out",
      kind: "welcome",
      gmailId: delivery.gmailId,
      threadId: delivery.threadId,
      headerMessageId: delivery.headerMessageId,
      fromAddress: delivery.email.from.email,
      toAddress: to,
      subject: SUBJECT,
      body: delivery.email.body,
      sentBy: "stripe sync",
    });
    await record("stripe sync", "sent welcome email", { businessId: business.id, detail: to });
  } catch (error) {
    await record("stripe sync", "welcome email failed", { businessId: business.id, detail: (error as Error).message });
    throw error;
  }
}
