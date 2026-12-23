import "server-only";
import { eq } from "drizzle-orm";
import { planHasEnded } from "@/lib/cancellation";
import { reportBody, reportSubject } from "@/lib/monthlyReport";
import type { SiteAnalytics } from "@/lib/siteAnalytics";
import { record } from "../activity";
import { raiseFlag } from "../bots/flags";
import { db } from "../db/client";
import { settings } from "../db/schema";
import { siteName } from "../editor/signInLinks";
import { env } from "../env";
import { analyticsBetween, type Period } from "../integrations/webAnalytics";
import { SendOutcomeUnknown } from "../mail/gmail";
import { deliver } from "../mail/outbox";
import { withTeamSignatureHtml } from "../mail/teamSignature";
import { STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { analyticsProject } from "../portal/context";
import { sitesWithProjects, type SiteWithProject } from "../sites/clientSites";

/** The last day the job runs. A report still missing then is put in front of the founders. */
const LAST_TRY_DAY = 7;

const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The calendar month before `now`, and the month before that. */
function lastTwoMonths(now: Date): { current: Period; previous: Period; label: string; earlier: string; key: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const previousStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const previousEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 0));
  return {
    current: { since: isoDay(start), until: isoDay(end) },
    previous: { since: isoDay(previousStart), until: isoDay(previousEnd) },
    label: monthName.format(start),
    earlier: monthName.format(previousStart),
    key: isoDay(start).slice(0, 7),
  };
}

async function sentThisMonth(key: string): Promise<Set<string>> {
  const [row] = await (await db()).select().from(settings).where(eq(settings.key, `report.monthly.${key}`));
  return new Set((row?.value as string[] | undefined) ?? []);
}

async function saveSent(key: string, slugs: Set<string>) {
  const value = [...slugs];
  await (await db())
    .insert(settings)
    .values({ key: `report.monthly.${key}`, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

type Month = ReturnType<typeof lastTwoMonths>;

type Outcome = "sent" | "unconfirmed" | "unavailable" | "failed" | "stopped" | "not_live";

/** Whether the site was a client's live website for any part of the month. A yearly plan runs on after it is cancelled. */
function wasLiveIn({ launchedAt, cancelledAt, planEndsAt }: SiteWithProject, { current }: Month): boolean {
  const endedAt = planEndsAt ?? cancelledAt;
  const launchedLater = Boolean(launchedAt && isoDay(launchedAt) > current.until);
  const endedEarlier = Boolean(endedAt && isoDay(endedAt) < current.since);
  return !launchedLater && !endedEarlier;
}

/** Analytics that is switched off reads as all zeros, so zeros are never sent as a site's numbers. */
async function countsFor(site: SiteWithProject, month: Month): Promise<SiteAnalytics | null> {
  const analytics = await analyticsBetween(analyticsProject(site), month.current, month.previous);
  if (analytics.state !== "ok") return null;
  const { visitors, pageviews } = analytics.data;
  return visitors.now === 0 && pageviews.now === 0 ? null : analytics.data;
}

async function noteFailed(site: SiteWithProject, detail: string) {
  await record("monthly report", "monthly report failed", { businessId: site.businessId, detail });
}

async function emailReport(site: SiteWithProject, month: Month, data: SiteAnalytics) {
  const body = reportBody(data, {
    firstName: site.ownerFirstName,
    siteName: siteName(site.businessName, site.url),
    dashboardUrl: new URL("/portal", env.siteUrl()).toString(),
    month: month.label,
    earlier: month.earlier,
  });
  const subject = reportSubject(data, month.label);
  await deliver((from) => ({ from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" }, to: site.ownerEmail, subject, body, html: withTeamSignatureHtml(body) }), await studioMailboxId());
}

async function reportOne(site: SiteWithProject, month: Month): Promise<Outcome> {
  if (site.reportStoppedAt) return "stopped";
  if (!wasLiveIn(site, month)) return "not_live";
  const data = await countsFor(site, month);
  if (!data) {
    await noteFailed(site, "No visitor numbers to report. Check that Web Analytics is on for the site.");
    return "unavailable";
  }
  try {
    await emailReport(site, month, data);
  } catch (error) {
    await noteFailed(site, (error as Error).message);
    return error instanceof SendOutcomeUnknown ? "unconfirmed" : "failed";
  }
  return "sent";
}

async function noteSent(site: SiteWithProject, month: Month) {
  await record("monthly report", "sent the monthly report", { businessId: site.businessId, detail: `${month.label} to ${site.ownerEmail}` }).catch((error) => console.error("[monthly report] log", error));
}

type Card = { headline: string; ask: string; details: string };

async function askFounders(site: SiteWithProject, card: Card) {
  await raiseFlag("runner", site.businessId, { ...card, needs: "fix", options: [], fixer: "either", topic: "other", urgent: false }).catch((error) => console.error("[monthly report] card", error));
}

const nameOf = (site: SiteWithProject) => site.businessName ?? site.slug;

const missingCard = (site: SiteWithProject, month: Month): Card => ({
  headline: `${nameOf(site)} has no monthly report yet`,
  ask: `Check the site's Web Analytics on Vercel and the studio inbox, then send the ${month.label} report.`,
  details: `The ${month.label} report was still unsent on day ${LAST_TRY_DAY}.`,
});

const unconfirmedCard = (site: SiteWithProject, month: Month): Card => ({
  headline: `Did the monthly report to ${nameOf(site)} go out?`,
  ask: `Look in Sent in Gmail for the ${month.label} report to ${site.ownerEmail}. If it is not there, send it by hand.`,
  details: "Gmail did not confirm the send, so the report is not sent again by itself.",
});

/** An unconfirmed report may be in the owner's inbox already, so it counts as handled and is never sent again. */
const isHandled = (outcome: Outcome) => outcome === "sent" || outcome === "unconfirmed";

const isMissing = (outcome: Outcome) => outcome === "unavailable" || outcome === "failed";

/**
 * Emails each live site's owner what last month brought: the taps on their buttons, visitors, the main source and
 * anything that needs a look. It runs on each of the first seven days until every report has gone. A send that Gmail
 * did not confirm is left for a founder to check.
 */
export async function sendMonthlyReports(now = new Date()): Promise<Record<string, Outcome>> {
  const month = lastTwoMonths(now);
  const sent = await sentThisMonth(month.key);
  const outcomes: Record<string, Outcome> = {};
  for (const site of await sitesWithProjects()) {
    if (sent.has(site.slug) || planHasEnded(site, now)) continue;
    const outcome = await reportOne(site, month);
    outcomes[site.slug] = outcome;
    if (isMissing(outcome) && now.getUTCDate() >= LAST_TRY_DAY) await askFounders(site, missingCard(site, month));
    if (!isHandled(outcome)) continue;
    sent.add(site.slug);
    await saveSent(month.key, sent);
    if (outcome === "sent") await noteSent(site, month);
    else await askFounders(site, unconfirmedCard(site, month));
  }
  return outcomes;
}
