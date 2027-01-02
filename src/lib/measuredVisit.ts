/** What may leave the browser when we count visits to defect.tech. Pure, so the tests can read every rule. */

/** Where the browser sends events. src/proxy.ts passes them on to PostHog without our cookies. */
export const EVENTS_PATH = "/relay";

/** PostHog's own class: an element with it is a blank box in a recording. Our own tools' layouts have it, and so do sign-in codes. */
export const NEVER_RECORDED = "ph-no-capture";

/** Our own tools show every client's and lead's details, so nothing there is counted. */
const PRIVATE_AREAS = ["/admin", "/designer"];

/** The only pages we record, and only for a site's owner who agreed to it. */
const RECORDED_AREA = "/portal";

/** Clicks are recorded with the text of what was clicked, so only on pages that read the same for everyone. */
export const CLICK_PAGES = [/^https?:\/\/[^/]+\/(?:(?:start|call|team|terms|privacy)\/?)?(?:[?#].*)?$/];

/** These addresses carry a business's private code. */
const PRIVATE_CODE = /\/(welcome|p|review)\/[^/?#"'\s]+/g;

const QUERY = /\?([\w.~-]+=[^#"'\s]*)/g;
const CAMPAIGN = /^utm_(source|medium|campaign|term|content)=/;

const inArea = (path: string, area: string) => path === area || path.startsWith(`${area}/`);

export const isMeasuredPath = (path: string) => !PRIVATE_AREAS.some((area) => inArea(path, area));

export const isRecordedPath = (path: string) => inArea(path, RECORDED_AREA);

/** Campaign tags stay. Everything else goes, such as sign-in tokens and Stripe's checkout ids. */
function campaignOnly(_query: string, pairs: string) {
  const kept = pairs.split("&").filter((pair) => CAMPAIGN.test(pair));
  return kept.length > 0 ? `?${kept.join("&")}` : "";
}

export const withoutSecrets = (text: string) => text.replace(PRIVATE_CODE, "/$1/[code]").replace(QUERY, campaignOnly);

function scrub(value: unknown): unknown {
  if (typeof value === "string") return withoutSecrets(value);
  if (Array.isArray(value)) return value.map(scrub);
  if (value?.constructor !== Object) return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrub(inner)]));
}

/** The recorder cleaned these already, as RECORDING in analytics.ts asks, and then compressed them. Editing the result breaks the recording. */
const RECORDED_DATA = "$snapshot_data";

/** A welcome page's title names the business, so no event carries a title. */
export function scrubProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const sent = Object.entries(properties).filter(([key]) => key !== "title");
  return Object.fromEntries(sent.map(([key, value]) => [key, key === RECORDED_DATA ? value : scrub(value)]));
}
