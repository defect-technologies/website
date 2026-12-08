import "server-only";
import { templateCall, type LaunchRecord } from "@/lib/launchRecords";
import { SITE_URL } from "@/lib/seo";
import { applyUrl, domainConnectProvider, domainConnectReady } from "./domainConnect";
import { porkbunAuthorizeUrl, porkbunConnectReady } from "./porkbunConnect";

/** Where Porkbun and Domain Connect providers send the owner back. Porkbun matches it exactly, so it never varies. */
export const DOMAIN_CALLBACK = `${SITE_URL}/portal/domain-connected`;

/** A way for the owner to add a launch's records by approving them at their DNS provider. `state` comes back on the callback. */
export type OneClick = { provider: string; url: (state: string) => Promise<string> };

async function viaDomainConnect(domain: string, records: LaunchRecord[]): Promise<OneClick | null> {
  const call = templateCall(domain, records);
  if (!call || !domainConnectReady()) return null;
  const provider = await domainConnectProvider(domain);
  return provider && { provider: provider.name, url: async (state) => applyUrl(provider, domain, call, DOMAIN_CALLBACK, state) };
}

/**
 * The one-click route for an owner's domain, or null when they add the records by hand. Porkbun runs its own flow;
 * GoDaddy, Cloudflare, Squarespace, IONOS and others run Domain Connect once they've onboarded our template.
 */
export async function oneClickFor(domain: string, dnsHost: string | null, records: LaunchRecord[]): Promise<OneClick | null> {
  if (records.length === 0) return null;
  if (dnsHost === "Porkbun" && porkbunConnectReady()) return { provider: "Porkbun", url: (state) => porkbunAuthorizeUrl(domain, records, DOMAIN_CALLBACK, state) };
  return viaDomainConnect(domain, records);
}

/** The one-click route for a launch's records, while its domain doesn't reach the site yet. */
export async function pendingOneClick(domain: string | null, dnsHost: string | null, launch: { records: LaunchRecord[]; domainConnected: boolean } | null): Promise<OneClick | null> {
  if (!domain || !launch || launch.domainConnected) return null;
  return oneClickFor(domain, dnsHost, launch.records);
}
