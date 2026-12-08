import "server-only";
import { ACTIVE_JOB_STATUSES, type PreviewJobStatus } from "@/lib/previewJobs";
import type { LaunchRecord } from "@/lib/launchRecords";
import { buildAndLaunchState } from "../bots/sites";
import { domainFacts, launchDomainOf } from "../integrations/domain";
import { pendingOneClick, type OneClick } from "../integrations/oneClickDns";
import { businessById } from "../leads/businesses";
import type { PortalSite } from "../sites/clientSites";

export type StepState = "done" | "current" | "waiting";

/** Where a new client's website stands, step by step, and what the owner can do at each. */
export type GoingLive = {
  previewUrl: string;
  domain: string | null;
  dnsHost: string | null;
  makingChanges: boolean;
  liveUrl: string;
  records: LaunchRecord[];
  /** The DNS provider where the owner can approve the records in one step, or null when they add them by hand. */
  oneClickAt: string | null;
  launchFailed: boolean;
  steps: { changes: StepState; live: StepState; domain: StepState };
};

const isActive = (status: PreviewJobStatus | undefined) => Boolean(status && (ACTIVE_JOB_STATUSES as readonly string[]).includes(status));

type LaunchState = Awaited<ReturnType<typeof buildAndLaunchState>>["launch"];

function stepsFor(launch: LaunchState, domain: string | null): GoingLive["steps"] {
  const launched = launch?.status === "done";
  const domainStep: StepState = !launched ? "waiting" : !domain || launch.domainConnected ? "done" : "current";
  return {
    changes: launch ? "done" : "current",
    live: launched ? "done" : launch ? "current" : "waiting",
    domain: domainStep,
  };
}

/** An owner's lead with its builds, launch, domain and one-click route. Editors never get it. */
async function launchOf(site: PortalSite) {
  if (site.role !== "owner") return null;
  const lead = site.businessId ? await businessById(site.businessId) : null;
  if (!lead) return null;
  const domain = launchDomainOf(lead);
  const [{ previewBuild, launch }, facts] = await Promise.all([buildAndLaunchState(lead), domainFacts(lead.website).catch(() => null)]);
  const oneClick = await pendingOneClick(domain, facts?.dnsHost ?? null, launch);
  return { lead, domain, previewBuild, launch, facts, oneClick };
}

/** Where the owner approves their domain's records in one step, if their DNS provider offers it. */
export async function oneClickForSite(site: PortalSite): Promise<OneClick | null> {
  return (await launchOf(site))?.oneClick ?? null;
}

/** The launch checklist is the owner's: editors never see it. */
export async function goingLiveFor(site: PortalSite): Promise<GoingLive | null> {
  const state = await launchOf(site);
  if (!state) return null;
  const { lead, domain, previewBuild, launch, facts, oneClick } = state;
  return {
    previewUrl: lead.previewUrl,
    domain,
    dnsHost: facts?.dnsHost ?? null,
    makingChanges: isActive(previewBuild?.status),
    liveUrl: launch?.liveUrl ?? "",
    records: launch?.records ?? [],
    oneClickAt: oneClick?.provider ?? null,
    launchFailed: launch?.status === "failed",
    steps: stepsFor(launch, domain),
  };
}

/** Done once the website is live and its domain points at it. */
export const isFinished = (going: GoingLive) => Object.values(going.steps).every((state) => state === "done");
