/** What a Stripe subscription says about cancelling and ending. Times are Stripe's seconds. */
export type SubscriptionCancelState = {
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  canceled_at: number | null;
  ended_at?: number | null;
  current_period_end?: number;
  items?: { data: { current_period_end?: number }[] };
  cancellation_details?: { reason: string | null } | null;
};

/** Stripe's statuses for a plan whose last charge failed. */
export const PAST_DUE_STATUSES = ["past_due", "unpaid"];
export const CHARGING_STATUSES = ["active", "trialing", ...PAST_DUE_STATUSES];

/** The Terms keep a cancelled client's website up at least this long, so they have time to move it. */
export const HOSTING_DAYS_AFTER_CANCEL = 30;

const fromSeconds = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000) : null);

const isCancelling = (subscription: SubscriptionCancelState) => subscription.status === "canceled" || subscription.cancel_at_period_end || Boolean(subscription.cancel_at);

/**
 * When the client cancelled, or null while their plan runs. A plan set to end at the period's end is cancelled from the
 * moment they asked, and a plan they resumed before it ended is running again.
 */
export function cancelledAt(subscription: SubscriptionCancelState, now = new Date()): Date | null {
  if (!isCancelling(subscription)) return null;
  return fromSeconds(subscription.canceled_at) ?? now;
}

/** When a cancelled plan ends or ended, or null while it runs. */
export function planEndsAt(subscription: SubscriptionCancelState): Date | null {
  if (!isCancelling(subscription)) return null;
  const periodEnd = subscription.items?.data[0]?.current_period_end ?? subscription.current_period_end;
  return fromSeconds(subscription.ended_at ?? subscription.cancel_at ?? periodEnd);
}

/** The day their website may go offline: 30 days after they cancelled, or the end of the paid period if later. */
export function siteOnlineUntil(client: { cancelledAt: Date | null; planEndsAt: Date | null }): Date | null {
  if (!client.cancelledAt) return null;
  const notice = new Date(client.cancelledAt.getTime() + HOSTING_DAYS_AFTER_CANCEL * 24 * 60 * 60 * 1000);
  return client.planEndsAt && client.planEndsAt > notice ? client.planEndsAt : notice;
}

/** A client who left may be taken offline once their hosting time is over, so that site not answering is no fault. */
export function shouldBeOnline(client: { cancelledAt: Date | null; planEndsAt: Date | null }, now = new Date()): boolean {
  const until = siteOnlineUntil(client);
  return !until || until > now;
}

export function planHasEnded(client: { planEndsAt: Date | null }, now = new Date()): boolean {
  return Boolean(client.planEndsAt && client.planEndsAt <= now);
}

/** A client who paid keeps their full service until their plan ends. */
export function hasRunningPlan(client: { paidAt: Date | null; planEndsAt: Date | null }, now = new Date()): boolean {
  return Boolean(client.paidAt) && !planHasEnded(client, now);
}

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/** A plan's dates, written the same way wherever we tell anyone about them. */
export const planDate = (date: Date) => longDate.format(date);
