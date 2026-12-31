import "server-only";
import { isPreviewHost, PREVIEW_ALIAS_DOMAIN } from "@/lib/previewHosts";
import type { JobKind } from "@/lib/previewJobs";
import { BotError } from "../bots/http";
import type { Business } from "../db/schema";
import { env } from "../env";
import { deploymentAt, productionSite } from "../integrations/vercel";

type Reported = { previewUrl?: string; launch?: { projectId: string; liveUrl: string } };

const hostOf = (url: string) => new URL(url).hostname;

function canAskVercel(): boolean {
  const { token, teamId } = env.vercel();
  return Boolean(token && teamId);
}

async function isOurPreview(host: string): Promise<boolean> {
  if (host.endsWith(`.${PREVIEW_ALIAS_DOMAIN}`)) return true;
  const { previewProject } = env.vercel();
  if (!canAskVercel() || !previewProject) return isPreviewHost(host);
  const deployment = await deploymentAt(host);
  return Boolean(deployment && [deployment.projectId, deployment.name].includes(previewProject));
}

async function isThisSitesAddress(host: string, projectId: string, lead: Business): Promise<boolean> {
  if (!canAskVercel()) return host.endsWith(".vercel.app");
  const site = await productionSite(projectId);
  return Boolean(site && site.name === `site-${lead.slug}` && site.hosts.includes(host));
}

const launchIsOurs = async (lead: Business, { launch }: Reported) => !launch || isThisSitesAddress(hostOf(launch.liveUrl), launch.projectId, lead);

const CHECKS: Record<JobKind, (lead: Business, body: Reported) => Promise<boolean>> = {
  preview: async (_lead, { previewUrl }) => !previewUrl || isOurPreview(hostOf(previewUrl)),
  launch: launchIsOurs,
  prepare: launchIsOurs,
};

/** Refuses a finished job whose address isn't one of our deployments. When Vercel can't be asked, the runner reports again. */
export async function requireOurAddresses(kind: JobKind, lead: Business, body: Reported): Promise<void> {
  const ours = await CHECKS[kind](lead, body).catch((error: unknown) => {
    console.error("[runner] couldn't check a reported address", error);
    throw new BotError(502, "Vercel couldn't be asked about the reported address. Send the report again.");
  });
  if (!ours) throw new BotError(400, "The reported address isn't a deployment of ours for this job.");
}
