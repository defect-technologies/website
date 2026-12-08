/** A DNS record a launch asks the owner to create, as site-kit's promote script reports it. */
export type LaunchRecord = { host: string; type: "A" | "CNAME" | "TXT"; name: string; value: string };

export const VERCEL_A = "76.76.21.21";
export const VERCEL_CNAME = "cname.vercel-dns.com";
const VERIFY_PREFIX = "vc-domain-verify=";

/** The groups and variables to apply our Domain Connect template (domain-connect/defect.tech.website.json) with. */
export type TemplateCall = { groups: string[]; variables: Record<string, string> };

const pointsBareDomain = (record: LaunchRecord, domain: string) => record.type === "A" && record.host === domain && record.name === "@" && record.value === VERCEL_A;
const pointsWww = (record: LaunchRecord, domain: string) => record.type === "CNAME" && record.host === `www.${domain}` && record.name === "www" && record.value === VERCEL_CNAME;

/** Which of the template's two ownership checks a TXT record is, by the host Vercel asked about. */
function verificationOf(record: LaunchRecord, domain: string): { group: string; variable: string; token: string } | null {
  if (record.type !== "TXT" || record.name !== "_vercel" || !record.value.startsWith(VERIFY_PREFIX)) return null;
  const which = { [domain]: "apex", [`www.${domain}`]: "www" }[record.host];
  return which ? { group: `verify-${which}`, variable: `verify${which}`, token: record.value.slice(VERIFY_PREFIX.length) } : null;
}

/**
 * How to ask for a launch's records with our template, or null when the template can't make them exactly: a launch
 * at a subdomain, or a record Vercel asked for that the template doesn't hold. The owner then adds them by hand.
 */
export function templateCall(domain: string, records: LaunchRecord[]): TemplateCall | null {
  const pointing = records.filter((record) => pointsBareDomain(record, domain) || pointsWww(record, domain));
  if (pointing.length !== 2 || pointing[0].type === pointing[1].type) return null;
  const checks = records.filter((record) => !pointing.includes(record)).map((record) => verificationOf(record, domain));
  if (checks.some((check) => check === null)) return null;
  const found = checks.filter((check) => check !== null);
  return { groups: ["site", ...found.map((check) => check.group)], variables: Object.fromEntries(found.map((check) => [check.variable, check.token])) };
}

/** A record in Porkbun DNS Connect's request. The bare domain's A record replaces the old website's. */
export type PorkbunRecord = { type: string; host: string; content: string; ttl: number; replace?: true };

export function porkbunRecords(records: LaunchRecord[]): PorkbunRecord[] {
  return records.map((record) => ({ type: record.type, host: record.name, content: record.value, ttl: 3600, ...(record.type === "A" ? { replace: true as const } : {}) }));
}
