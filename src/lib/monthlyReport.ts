/** The monthly email to a site's owner, as plain text. Kept free of server code so it can be checked on its own. */
import { ACTIONS, totalActions, insights, mainSource, type SiteAnalytics } from "./siteAnalytics";
import { TEAM_SIGN_OFF } from "./teamSignOff";

const count = (value: number) => value.toLocaleString("en-US");
export const plural = (value: number, one: string, many: string) => `${count(value)} ${value === 1 ? one : many}`;

function tapsLine(data: SiteAnalytics, earlier: string): string {
  const total = totalActions(data);
  if (total.now === 0) return "Nobody tapped call, directions, email or book.";
  const parts = ACTIONS.map((action) => `${count(data.actions[action].now)} on ${action}`);
  const difference = total.now - total.before;
  const change = difference === 0 ? `the same as in ${earlier}` : `${count(Math.abs(difference))} ${difference > 0 ? "more" : "fewer"} than in ${earlier}`;
  return `Your buttons were tapped ${plural(total.now, "time", "times")}: ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}. That's ${change}.`;
}

/** Taps lead the subject, and a month without any leads with the visitors instead. */
export function reportSubject(data: SiteAnalytics, month: string): string {
  const taps = totalActions(data).now;
  const lead = taps > 0 ? `${plural(taps, "tap", "taps")} on your buttons` : `${plural(data.visitors.now, "person", "people")} visited`;
  return `Your website in ${month}: ${lead}`;
}

export type ReportFor = { firstName: string | null; siteName: string; dashboardUrl: string; month: string; earlier: string };

/** What happened last month in plain words, anything worth a look, then where to see more. */
export function reportBody(data: SiteAnalytics, { firstName, siteName, dashboardUrl, month, earlier }: ReportFor): string {
  const source = mainSource(data);
  const notes = insights(data, 30).filter((item) => item.tone !== "good");
  return [
    `Hi ${firstName || "there"},`,
    "",
    `Here's how the ${siteName} website did in ${month}.`,
    "",
    tapsLine(data, earlier),
    `${plural(data.visitors.now, "person", "people")} visited and viewed ${plural(data.pageviews.now, "page", "pages")}.`,
    ...(source ? [`Most of those taps came from ${source.label}.`] : []),
    ...notes.flatMap((note) => ["", `${note.title}. ${note.detail}`]),
    "",
    `Your dashboard has the details, and you can pick any time period there: ${dashboardUrl}`,
    "",
    "Warmly,",
    ...TEAM_SIGN_OFF,
  ].join("\n");
}
