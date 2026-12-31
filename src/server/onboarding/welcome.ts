import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { SENT_UNCONFIRMED, STUDIO_INBOX, STUDIO_NAME } from "@/lib/senders";
import { record } from "../activity";
import { db } from "../db/client";
import { messages, type Business } from "../db/schema";
import { env } from "../env";
import { launchDomainOf } from "../integrations/domain";
import { monthlyPriceOf } from "../leads/priceArm";
import { SendOutcomeUnknown } from "../mail/gmail";
import { connectedMailboxes, deliver } from "../mail/outbox";
import { TEAM_SIGNATURE_TEXT, withTeamSignatureHtml } from "../mail/teamSignature";
import { refuseTestMail } from "../leads/testMark";

const SUBJECT = "Welcome to Defect Technologies";
export { STUDIO_INBOX, STUDIO_NAME };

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

/** Their domain doesn't move when the website goes online, so the first email says when it does. */
const domainLine = (domain: string | null) => (domain ? `${domain} keeps showing your old website until you connect it there, and we can do that for you. ` : "");

function welcomeBody(business: Business) {
  const portal = new URL(`/portal/sign-in?site=${encodeURIComponent(business.slug)}`, env.siteUrl()).toString();
  return [
    `Hi ${business.ownerFirstName || "there"},`,
    "",
    `Thank you for signing up! We're so happy to have ${business.businessName} with us.`,
    "",
    `Your portal is ready: ${portal}`,
    "",
    `Sign in with this email address to see each step to putting your new website online. ${domainLine(launchDomainOf(business))}It's also where you'll manage your plan.`,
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

async function alreadyWelcomed(business: Business, since: Date | undefined) {
  const [sent] = await (await db())
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.kind, "welcome"), since && gte(messages.at, since)))
    .limit(1);
  return Boolean(sent);
}

type Welcome = { to: string; body: string; gmailId: string | null; threadId: string | null; headerMessageId: string; fromAddress: string; mailboxId: string | null; sentBy: string };

async function saveWelcome(business: Business, { to, ...sent }: Welcome) {
  await (await db()).insert(messages).values({ businessId: business.id, direction: "out", kind: "welcome", toAddress: to, subject: SUBJECT, ...sent });
}

/** Kept on record when Gmail gives no answer, so the next sync does not send it a second time. */
const unconfirmed = (to: string, body: string): Welcome => ({ to, body, gmailId: null, threadId: null, headerMessageId: "", fromAddress: STUDIO_INBOX, mailboxId: null, sentBy: SENT_UNCONFIRMED });

/**
 * Sent once, right after Stripe reports the checkout, and never again for a business that has the email on record.
 * A client who signs up again is sent it again, with the plan's terms: `since` is when the new plan started.
 * It always comes from the studio inbox, where the Onboarding bot follows up. A failure is thrown to the payment's
 * follow-ups, which flag it for the founders, and the next sync tries again.
 */
export async function sendWelcome(business: Business, to: string, since?: Date, sentBy = "stripe sync") {
  refuseTestMail(business);
  if (await alreadyWelcomed(business, since)) return;
  const body = welcomeBody(business);
  try {
    const delivery = await deliver(
      (from) => ({ from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" }, to, subject: SUBJECT, body, html: withTeamSignatureHtml(body) }),
      await studioMailboxId(),
    );
    const { gmailId, threadId, headerMessageId } = delivery;
    await saveWelcome(business, { to, body: delivery.email.body, gmailId, threadId, headerMessageId, fromAddress: delivery.email.from.email, mailboxId: delivery.mailbox?.id ?? null, sentBy });
    await record(sentBy, "sent welcome email", { businessId: business.id, detail: to });
  } catch (error) {
    if (error instanceof SendOutcomeUnknown) await saveWelcome(business, unconfirmed(to, body));
    await record(sentBy, "welcome email failed", { businessId: business.id, detail: (error as Error).message });
    throw error;
  }
}

/** A founder sends the welcome email once more, as after moving an account to another address. It goes to the address given and no other. */
export async function resendWelcome(business: Business, to: string, founderEmail: string) {
  await sendWelcome(business, to, new Date(), founderEmail);
}
