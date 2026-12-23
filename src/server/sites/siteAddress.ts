import "server-only";
import { connected } from "../integrations/domainRecords";
import { lastLaunch } from "../runner/jobs";

const hostOf = (url: string) => new URL(url).host;

/** The address that reaches this site today: its own once DNS points at us, the Vercel one until then. */
export async function answeringUrl(site: { url: string; businessId: string | null }): Promise<string> {
  if (!site.businessId) return site.url;
  const launch = await lastLaunch(site.businessId);
  if (!launch) return site.url;
  const { liveUrl, records } = launch.result;
  if (hostOf(site.url) === hostOf(liveUrl)) return liveUrl;
  return (await connected(records)) ? site.url : liveUrl;
}
