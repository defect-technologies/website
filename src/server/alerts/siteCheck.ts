import "server-only";
import { siteOnlineUntil } from "@/lib/cancellation";
import { raiseFlag, closeFlagsHeadlined, type HeadlinedCards } from "../bots/flags";
import { answeringUrl } from "../sites/siteAddress";
import { sitesWithProjects, type SiteWithProject } from "../sites/clientSites";
import { readAlertState, saveAlertState } from "./alertState";
import { settledInBatches } from "./batches";

const TRIES = 3;
const BETWEEN_TRIES_MS = 5_000;
const TIMEOUT_MS = 15_000;
const DOWN_KEY = "alert.sites-down";
const HAS_TITLE = /<title\b[^>]*>\s*[^<\s]/i;

type Wait = (milliseconds: number) => Promise<unknown>;
const pause: Wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function tryOnce(url: string, fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const response = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status !== 200) return `It answered ${response.status}.`;
    return HAS_TITLE.test(await response.text()) ? null : "It sent a page with no title.";
  } catch (error) {
    return `It did not answer: ${(error as Error).message}`;
  }
}

/** Why the page is not loading, after three tries, or null when any of them worked. */
export async function siteProblem(url: string, fetchImpl: typeof fetch = fetch, wait: Wait = pause): Promise<string | null> {
  let problem = await tryOnce(url, fetchImpl);
  for (let tried = 1; problem && tried < TRIES; tried += 1) {
    await wait(BETWEEN_TRIES_MS);
    problem = await tryOnce(url, fetchImpl);
  }
  return problem;
}

const DOWN_ENDING = "'s website isn't loading";
const downHeadline = (site: SiteWithProject) => `${site.businessName || site.slug}${DOWN_ENDING}`;
const downCards = (site: SiteWithProject): HeadlinedCards => (site.businessId ? { businessId: site.businessId, headlineEnding: DOWN_ENDING } : { businessId: null, headline: downHeadline(site) });

async function announceDown(site: SiteWithProject, url: string, problem: string) {
  await raiseFlag(
    "overseer",
    site.businessId,
    { headline: downHeadline(site), needs: "fix", ask: "Open the site. If it is down for you too, check its project in Vercel and its domain.", options: [], fixer: "either", topic: "other", urgent: true, link: url, details: problem },
    { ownCard: true },
  );
}

type Checked = { site: SiteWithProject; url: string; problem: string | null };

/** Announces a site that has just gone down, and closes the card of one that is back. */
async function noteChange({ site, url, problem }: Checked, down: Set<string>) {
  if (problem && !down.has(site.slug)) {
    await announceDown(site, url, problem);
    down.add(site.slug);
  }
  if (!problem && down.delete(site.slug)) await closeFlagsHeadlined(downCards(site), "Closed itself: the site loads again.", "site-check");
}

/** A client who left may be taken offline once their hosting time is over, so that site not loading is no fault. */
function shouldBeOnline(site: SiteWithProject, now = new Date()): boolean {
  const until = siteOnlineUntil(site);
  return !until || until > now;
}

/** Fetches every launched site we still host. The founders hear of each outage once, when it starts. */
export async function checkSites(fetchImpl: typeof fetch = fetch, wait: Wait = pause): Promise<{ checked: number; down: string[] }> {
  const sites = (await sitesWithProjects()).filter((site) => shouldBeOnline(site));
  const results = await settledInBatches(sites, async (site) => {
    const url = await answeringUrl(site);
    return { site, url, problem: await siteProblem(url, fetchImpl, wait) };
  });
  const before = new Set(await readAlertState<string[]>(DOWN_KEY, []));
  const down = new Set(sites.map((site) => site.slug).filter((slug) => before.has(slug)));
  for (const result of results) {
    if (result.status === "fulfilled") await noteChange(result.value, down);
    else console.error("[site-check] a site could not be checked", result.reason);
  }
  await saveAlertState(DOWN_KEY, [...down]);
  return { checked: sites.length, down: [...down] };
}
