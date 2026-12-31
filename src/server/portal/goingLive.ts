import "server-only";
import { ACTIVE_JOB_STATUSES, type PreviewJobStatus } from "@/lib/previewJobs";
import type { LaunchRecord } from "@/lib/launchRecords";
import { buildAndLaunchState } from "../bots/sites";
import type { Business } from "../db/schema";
import { domainFacts, launchDomainOf } from "../integrations/domain";
import { oldRecords, partlyMoved, type EmailCheck, type OldRecord } from "../integrations/domainRecords";
import { pendingOneClick, type OneClick } from "../integrations/oneClickDns";
import { businessById } from "../leads/businesses";
import { preparesOlderVersion } from "../runner/goLive";
import { launchesAreFull } from "../runner/jobs";
import type { PortalSite } from "../sites/clientSites";
import { mailCheck } from "../sites/domainCare";

export type StepState = "done" | "current" | "waiting";

/** Where a new client's website stands, step by step, and what the owner can do at each. */
export type GoingLive = {
  previewUrl: string;
  domain: string | null;
  dnsHost: string | null;
  makingChanges: boolean;
  liveUrl: string;
  records: LaunchRecord[];
  /** Whether moving the domain would disturb their email. Records are offered only when it is safe. */
  emailCheck: EmailCheck;
  /** What still points at the old website. */
  oldRecords: OldRecord[];
  /** Some of our settings are in already, so what remains of the old ones is why the step isn't done. */
  partlyMoved: boolean;
  /** What the old website does that the new one doesn't yet, as sentences. */
  oldSiteLosses: string[];
  /** The launch waits for another site that is going live. */
  launchQueuedBehind: boolean;
  /** The DNS provider where the owner can approve the records in one step, or null when they add them by hand. */
  oneClickAt: string | null;
  launchFailed: boolean;
  steps: { changes: StepState; live: StepState; domain: StepState };
};

const isActive = (status: PreviewJobStatus | undefined) => Boolean(status && (ACTIVE_JOB_STATUSES as readonly string[]).includes(status));

type LaunchState = Awaited<ReturnType<typeof buildAndLaunchState>>["launch"];

export function stepsFor(launch: Pick<NonNullable<LaunchState>, "status" | "liveUrl" | "domainConnected"> | null, domain: string | null, launchedAt: Date | null): GoingLive["steps"] {
  const launched = Boolean(launchedAt) || launch?.status === "done";
  const connected = !domain || !launch?.liveUrl || launch.domainConnected;
  return {
    changes: launched || launch ? "done" : "current",
    live: launched ? "done" : launch ? "current" : "waiting",
    domain: !launched ? "waiting" : connected ? "done" : "current",
  };
}

type DomainMove = Pick<GoingLive, "emailCheck" | "oldRecords" | "partlyMoved">;

const NOTHING_TO_MOVE: DomainMove = { emailCheck: "safe", oldRecords: [], partlyMoved: false };

/** What stands between the owner and their domain, looked up only while there are records to add. */
async function domainMove(lead: Business, domain: string | null, launch: LaunchState): Promise<DomainMove> {
  if (!domain || !launch?.records.length || launch.domainConnected) return NOTHING_TO_MOVE;
  const [check, old, moved] = await Promise.all([mailCheck(lead, domain), oldRecords(domain), partlyMoved(domain)]);
  return { emailCheck: check, oldRecords: old, partlyMoved: moved };
}

/** An owner's lead with its builds, launch, domain and one-click route. Editors never get it. */
async function launchOf(site: PortalSite) {
  if (site.role !== "owner") return null;
  const lead = site.businessId ? await businessById(site.businessId) : null;
  if (!lead) return null;
  const domain = launchDomainOf(lead);
  const [{ previewBuild, launch, oldSiteLosses }, facts] = await Promise.all([buildAndLaunchState(lead), domainFacts(lead.website).catch(() => null)]);
  const move = await domainMove(lead, domain, launch);
  const oneClick = move.emailCheck === "safe" ? await pendingOneClick(domain, facts?.dnsHost ?? null, launch) : null;
  return { lead, domain, previewBuild, launch, oldSiteLosses, facts, move, oneClick };
}

/** Where the owner approves their domain's records in one step, if their DNS provider offers it. */
export async function oneClickForSite(site: PortalSite): Promise<OneClick | null> {
  return (await launchOf(site))?.oneClick ?? null;
}

/** A client who cancelled before the launch has no checklist: nothing on it would work. */
const cancelledBeforeLaunch = (lead: Business) => Boolean(lead.cancelledAt && !lead.launchedAt);

/** What the launch itself contributes to the checklist. Records are offered only while the email is safe. */
async function launchProgress(launch: LaunchState, emailCheck: EmailCheck) {
  if (!launch) return { liveUrl: "", records: [], launchQueuedBehind: false };
  return {
    liveUrl: launch.liveUrl,
    records: emailCheck === "safe" ? launch.records : [],
    launchQueuedBehind: launch.status === "queued" && (await launchesAreFull()),
  };
}

/** The launch checklist is the owner's: editors never see it. */
export async function goingLiveFor(site: PortalSite): Promise<GoingLive | null> {
  const state = await launchOf(site);
  if (!state || cancelledBeforeLaunch(state.lead)) return null;
  const { lead, domain, previewBuild, launch, oldSiteLosses, facts, move, oneClick } = state;
  const steps = stepsFor(launch, domain, lead.launchedAt);
  return {
    previewUrl: lead.previewUrl,
    oldSiteLosses,
    domain,
    dnsHost: facts?.dnsHost ?? null,
    makingChanges: isActive(previewBuild?.status) || (await preparesOlderVersion(lead)),
    ...(await launchProgress(launch, move.emailCheck)),
    ...move,
    oneClickAt: oneClick?.provider ?? null,
    launchFailed: steps.live !== "done" && launch?.status === "failed",
    steps,
  };
}

/** Done once the website is live and its domain points at it. */
export const isFinished = (going: GoingLive) => Object.values(going.steps).every((state) => state === "done");
