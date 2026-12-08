import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import type { TemplateCall } from "@/lib/launchRecords";
import { fetchJson, publicRecords } from "./domain";

/**
 * Domain Connect (https://github.com/Domain-Connect/spec), the synchronous flow. The owner's DNS provider publishes
 * where its Domain Connect service is, we check it has onboarded our template (domain-connect/defect.tech.website.json),
 * and we send the owner there with the template's variables in a signed link. The owner signs in at their provider
 * and approves. The public half of DOMAIN_CONNECT_PRIVATE_KEY is the TXT record at KEY_HOST.defect.tech.
 */
export const TEMPLATE = { providerId: "defect.tech", serviceId: "website" } as const;
export const KEY_HOST = "_dcpubkeyv1";
const LOOKUP_TIMEOUT_MS = 4000;

type Settings = { providerName?: string; providerDisplayName?: string; urlSyncUX?: string; urlAPI?: string };

/** The provider's name for the owner to see and the address to send them to, when it applies our template. */
export type DomainConnectProvider = { name: string; urlSyncUX: string };

export const domainConnectReady = () => Boolean(process.env.DOMAIN_CONNECT_PRIVATE_KEY);

/** The PEM key, whether the variable holds real line breaks or \n escapes. */
const privateKeyPem = () => String(process.env.DOMAIN_CONNECT_PRIVATE_KEY).replace(/\\n/g, "\n");

async function appliesOurTemplate(urlAPI: string): Promise<boolean> {
  try {
    const url = `${urlAPI}/v2/domainTemplates/providers/${TEMPLATE.providerId}/services/${TEMPLATE.serviceId}`;
    return (await fetch(url, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS), cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

export async function domainConnectProvider(domain: string): Promise<DomainConnectProvider | null> {
  const [service] = await publicRecords(`_domainconnect.${domain}`, "TXT");
  if (!service) return null;
  const settings: Settings | null = await fetchJson(`https://${service}/v2/${encodeURIComponent(domain)}/settings`);
  if (!settings?.urlSyncUX || !settings.urlAPI || !(await appliesOurTemplate(settings.urlAPI))) return null;
  return { name: settings.providerDisplayName || settings.providerName || service, urlSyncUX: settings.urlSyncUX };
}

/** The query string with its signature: RSA SHA-256 over everything before key and sig, sig last for Cloudflare. */
export function signedQuery(query: string, pem: string): string {
  const signature = sign("RSA-SHA256", Buffer.from(query), createPrivateKey(pem)).toString("base64");
  return `${query}&key=${KEY_HOST}&sig=${encodeURIComponent(signature)}`;
}

export function applyUrl(provider: DomainConnectProvider, domain: string, call: TemplateCall, redirectUri: string, state: string): string {
  const query = new URLSearchParams([["domain", domain], ["groupId", call.groups.join(",")], ...Object.entries(call.variables), ["redirect_uri", redirectUri], ["state", state]]);
  const path = `/v2/domainTemplates/providers/${TEMPLATE.providerId}/services/${TEMPLATE.serviceId}/apply`;
  return `${provider.urlSyncUX}${path}?${signedQuery(query.toString(), privateKeyPem())}`;
}
