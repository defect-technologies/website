import "server-only";
import { STUDIO_DOMAIN } from "@/lib/coldSender";
import { ownedDomainOf, type DomainClues } from "@/lib/ownedDomain";

/** Where a domain's records are edited, from the suffix of its nameservers. */
const DNS_HOSTS: [suffix: string, name: string][] = [
  ["ns.cloudflare.com", "Cloudflare"],
  ["domaincontrol.com", "GoDaddy"],
  ["squarespacedns.com", "Squarespace"],
  ["googledomains.com", "Squarespace (formerly Google Domains)"],
  ["wixdns.net", "Wix"],
  ["registrar-servers.com", "Namecheap"],
  ["awsdns", "Amazon Route 53"],
  ["vercel-dns.com", "Vercel"],
  ["name.com", "Name.com"],
  ["hostgator.com", "HostGator"],
  ["bluehost.com", "Bluehost"],
  ["dreamhost.com", "DreamHost"],
  ["ionos.com", "IONOS"],
  ["ui-dns.", "IONOS"],
  ["networksolutions.com", "Network Solutions"],
  ["worldnic.com", "Network Solutions"],
  ["siteground.net", "SiteGround"],
  ["hover.com", "Hover"],
  ["porkbun.com", "Porkbun"],
  ["weebly.com", "Weebly"],
];

const LOOKUP_TIMEOUT_MS = 4000;

export type DomainFacts = {
  domain: string;
  /** The company the domain was bought from, where renewals are billed. */
  registrar: string | null;
  /** The company whose dashboard holds the domain's records: where website records get changed. */
  dnsHost: string | null;
  nameservers: string[];
};

export function domainOf(website: string) {
  try {
    return new URL(website.includes("://") ? website : `https://${website}`).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export async function fetchJson(url: string, accept = "application/json") {
  try {
    const response = await fetch(url, { headers: { accept, "user-agent": "defect.tech-admin/1.0 (+https://defect.tech)" }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS), cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

const RECORD_TYPES = { A: 1, AAAA: 28, CNAME: 5, MX: 15, NS: 2, TXT: 16 } as const;
export type RecordType = keyof typeof RECORD_TYPES;

/** DNS answer codes that say what a name holds: success, and no such name. */
const ANSWERED = [0, 3];

/** A long TXT record comes as several quoted strings, which read as one. */
const unquoted = (data: string) => data.replace(/"\s+"/g, "").replace(/^"|"$/g, "");

/** The data of a name's public records of one type, without trailing dots or TXT quotes. Null when the lookup failed. */
export async function lookupRecords(name: string, type: RecordType): Promise<string[] | null> {
  const answer = await fetchJson(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, "application/dns-json");
  if (!answer || !ANSWERED.includes(answer.Status ?? 0)) return null;
  const records: { type: number; data: string }[] = answer.Answer ?? [];
  return records.filter((record) => record.type === RECORD_TYPES[type]).map((record) => unquoted(record.data.replace(/\.$/, "")));
}

export async function publicRecords(name: string, type: RecordType): Promise<string[]> {
  return (await lookupRecords(name, type)) ?? [];
}

async function nameserversOf(domain: string): Promise<string[]> {
  return (await publicRecords(domain, "NS")).map((nameserver) => nameserver.toLowerCase());
}

type RdapEntity = { roles?: string[]; vcardArray?: [string, [string, unknown, string, string][]] };

async function registrarOf(domain: string): Promise<string | null> {
  const rdap = await fetchJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`, "application/rdap+json");
  const entities: RdapEntity[] = rdap?.entities ?? [];
  const registrar = entities.find((entity) => entity.roles?.includes("registrar"));
  const fullName = registrar?.vcardArray?.[1].find((field) => field[0] === "fn");
  return fullName ? String(fullName[3]) : null;
}

function dnsHostOf(nameservers: string[]) {
  const first = nameservers[0];
  if (!first) return null;
  return DNS_HOSTS.find(([suffix]) => first.includes(suffix))?.[1] ?? first;
}

/**
 * The domain a lead's site launches at: a founder's override, or the domain of their old website when the owner
 * controls it. Null when the old site lives on a builder's or link page's address the owner can't point anywhere.
 */
export function launchDomainOf(lead: DomainClues & { launchDomain: string }): string | null {
  return lead.launchDomain.trim().toLowerCase() || ownedDomainOf(lead);
}

/** Where a site launches when the owner has no domain of their own yet. They can connect one later. */
export function freeLaunchAddress(lead: { slug: string }): string {
  return `${lead.slug}.${STUDIO_DOMAIN}`;
}

/** The host the launch puts the site on: their own domain, or else the free address. */
export function launchHostOf(lead: DomainClues & { launchDomain: string; slug: string }): string {
  return launchDomainOf(lead) ?? freeLaunchAddress(lead);
}

/** Public facts about the lead's domain, so nobody has to ask the owner where it's managed. */
export async function domainFacts(website: string): Promise<DomainFacts | null> {
  const domain = domainOf(website);
  if (!domain) return null;
  const [nameservers, registrar] = await Promise.all([nameserversOf(domain), registrarOf(domain)]);
  return { domain, registrar, dnsHost: dnsHostOf(nameservers), nameservers };
}
