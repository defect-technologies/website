import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { businessDaysSince } from "@/lib/businessDays";
import type { FlagTopic } from "@/lib/flags";
import { raiseFlag, type NewFlag } from "../bots/flags";
import { db } from "../db/client";
import { businesses, settings, type Business } from "../db/schema";
import { env } from "../env";
import { emailFounders } from "../flags/notify";

/** A paid client still not live after this many business days is a founder's to chase. */
export const LAUNCH_WITHIN_BUSINESS_DAYS = 2;
const PAST_DUE_KEY = "alert.past-due";
const UNLAUNCHED_KEY = "alert.unlaunched";

type Client = Pick<Business, "id" | "businessName" | "slug">;

const nameOf = (client: Client) => (client.businessName || client.slug).slice(0, 40);
const adminLink = (client: Client) => new URL(`/admin/business/${client.id}`, env.siteUrl()).toString();

type MoneyFlag = { headline: string; topic: FlagTopic; details: string } & ({ needs: "nothing" } | { needs: "fix"; ask: string });

/**
 * Opens a card on the founders' review queue and emails them now. An urgent card emails them through raiseFlag; any
 * other money card is emailed here, since its place in the evening digest is too late to hear about money.
 */
async function tellFounders(client: Client, money: MoneyFlag) {
  const urgent = money.needs === "fix";
  const flag: NewFlag = { options: [], fixer: "either", urgent, ask: "", link: adminLink(client), ...money };
  await raiseFlag("overseer", client.id, flag);
  if (!urgent) await emailFounders(money.headline, [money.details, `See it here: ${adminLink(client)}`].join("\n\n"));
}

/** Never lets a failed card or email stop the payment, sync or launch that raised it. */
async function safely(what: string, tell: () => Promise<void>) {
  await tell().catch((error) => console.error(`[money] telling the founders about ${what}`, error));
}

export function tellFoundersOfPayment(client: Client, plan: string) {
  return safely("a payment", () =>
    tellFounders(client, { headline: `${nameOf(client)} signed up at ${plan}`, needs: "nothing", topic: "billing", details: `${client.businessName} paid for their plan (${plan}). The Onboarding bot takes it from here.` }),
  );
}

const STEP_FIX: Record<string, string> = {
  portal: "Open their portal by hand in Sites, with the email they paid with.",
  stage: "Move the lead to Paid in Details.",
  "welcome email": "Check that hello@defect.tech is connected in Settings > Connections. The next sync sends the email again.",
};

export function flagPaidStepFailed(client: Client, step: string, error: Error) {
  return safely(`a failed ${step}`, () =>
    tellFounders(client, {
      headline: `${nameOf(client)} paid, but their ${step} didn't go through`,
      needs: "fix",
      ask: STEP_FIX[step] ?? "Finish this step by hand.",
      topic: "launch",
      details: `After the payment, the ${step} step failed: ${error.message}. The sync tries it again every half hour.`,
    }),
  );
}

export function flagCancellation(client: Client) {
  return safely("a cancellation", () =>
    tellFounders(client, { headline: `${nameOf(client)} cancelled their plan`, needs: "nothing", topic: "billing", details: `${client.businessName} cancelled at Stripe. Their site stays up for at least 30 days after the plan ends.` }),
  );
}

async function readIds(key: string): Promise<Set<string>> {
  const [row] = await (await db()).select().from(settings).where(eq(settings.key, key));
  return new Set((row?.value as string[] | undefined) ?? []);
}

async function saveIds(key: string, ids: Set<string>) {
  const value = [...ids];
  await (await db()).insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

/** Flags each client once when they go past due, and again only if they recover and fall behind again. */
export async function flagPastDueClients(pastDue: Client[], current: string[]) {
  const flagged = await readIds(PAST_DUE_KEY);
  for (const id of current) flagged.delete(id);
  for (const client of pastDue.filter((candidate) => !flagged.has(candidate.id))) {
    await safely("a missed payment", () =>
      tellFounders(client, {
        headline: `${nameOf(client)}'s payment didn't go through`,
        needs: "fix",
        ask: "Email them to update their card from Billing in their portal. Stripe tries the card again meanwhile.",
        topic: "billing",
        details: "Their Stripe plan is past due: the last charge failed.",
      }),
    );
    flagged.add(client.id);
  }
  await saveIds(PAST_DUE_KEY, flagged);
}

async function paidNotLaunched() {
  return (await db())
    .select({ id: businesses.id, businessName: businesses.businessName, slug: businesses.slug, paidAt: businesses.paidAt })
    .from(businesses)
    .where(and(isNotNull(businesses.paidAt), isNull(businesses.launchedAt), isNull(businesses.cancelledAt), eq(businesses.stage, "paid")));
}

/** Flags, once each, a client who paid more than two business days ago and whose site isn't live yet. */
export async function flagUnlaunchedClients(now = new Date()): Promise<number> {
  const flagged = await readIds(UNLAUNCHED_KEY);
  const late = (await paidNotLaunched()).filter((client) => client.paidAt && businessDaysSince(client.paidAt, now) > LAUNCH_WITHIN_BUSINESS_DAYS && !flagged.has(client.id));
  for (const client of late) {
    await safely("a late launch", () =>
      tellFounders(client, {
        headline: `${nameOf(client)} paid but their site isn't live yet`,
        needs: "fix",
        ask: "See what the launch is waiting on and press Launch site, or tell the Onboarding bot what's missing.",
        topic: "launch",
        details: `They paid more than ${LAUNCH_WITHIN_BUSINESS_DAYS} business days ago and the site hasn't launched.`,
      }),
    );
    flagged.add(client.id);
  }
  await saveIds(UNLAUNCHED_KEY, flagged);
  return late.length;
}
