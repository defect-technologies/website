import "server-only";
import { VERCEL_A, type LaunchRecord } from "@/lib/launchRecords";
import { nameInSettings } from "@/lib/ownDomain";
import { lookupRecords, type RecordType } from "./domain";

export type OldRecord = { type: "A" | "AAAA" | "CNAME"; name: string; value: string };
export type EmailCheck = "safe" | "at-risk" | "unknown";

const apexOf = (host: string) => host.split(".").slice(-2).join(".");
const pointsAtVercel = (name: string) => name.endsWith("vercel-dns.com");

async function hasOnly(host: string, address: string): Promise<boolean> {
  const [v4, v6] = await Promise.all([lookupRecords(host, "A"), lookupRecords(host, "AAAA")]);
  return Boolean(v4?.length) && v4!.every((answer) => answer === address) && v6?.length === 0;
}

const IS_IN_PLACE: Record<LaunchRecord["type"], (entry: LaunchRecord) => Promise<boolean>> = {
  A: (entry) => hasOnly(entry.host, entry.value),
  CNAME: async (entry) => (await lookupRecords(entry.host, "CNAME"))?.some(pointsAtVercel) ?? false,
  TXT: async (entry) => (await lookupRecords(`${entry.name}.${apexOf(entry.host)}`, "TXT"))?.some((data) => data.includes(entry.value)) ?? false,
};

/** Whether the owner's domain already points at the launched site, with any ownership check Vercel asked for. */
export async function connected(records: LaunchRecord[]): Promise<boolean> {
  if (records.length === 0) return false;
  return (await Promise.all(records.map((entry) => IS_IN_PLACE[entry.type](entry)))).every(Boolean);
}

/** Whether any of the bare domain's addresses is already ours. */
export async function partlyMoved(domain: string): Promise<boolean> {
  return (await lookupRecords(domain, "A"))?.includes(VERCEL_A) ?? false;
}

const recordsAt = (type: OldRecord["type"], name: OldRecord["name"], values: string[] | null) => (values ?? []).map((value) => ({ type, name, value }));

async function oldWwwRecords(host: string): Promise<OldRecord[]> {
  const alias = (await lookupRecords(host, "CNAME")) ?? [];
  if (alias.length > 0) return recordsAt("CNAME", "www", alias.filter((name) => !pointsAtVercel(name)));
  const [v4, v6] = await Promise.all([lookupRecords(host, "A"), lookupRecords(host, "AAAA")]);
  return [...recordsAt("A", "www", v4?.filter((value) => value !== VERCEL_A) ?? []), ...recordsAt("AAAA", "www", v6)];
}

/** What a name under a domain points at now. Its own settings go, and the domain's stay. */
async function oldSubdomainRecords(host: string, name: string): Promise<OldRecord[]> {
  return (await oldWwwRecords(host)).map((entry) => ({ ...entry, name }));
}

/** What still sends visitors to the old website, so it has to be replaced or deleted. */
export async function oldRecords(domain: string): Promise<OldRecord[]> {
  const name = nameInSettings(domain);
  if (name !== "@") return oldSubdomainRecords(domain, name);
  const [v4, v6, www] = await Promise.all([lookupRecords(domain, "A"), lookupRecords(domain, "AAAA"), oldWwwRecords(`www.${domain}`)]);
  return [...recordsAt("A", "@", v4?.filter((value) => value !== VERCEL_A) ?? []), ...recordsAt("AAAA", "@", v6), ...www];
}

/** The names mail programs are commonly set up with. */
const MAIL_HOSTS = ["mail", "smtp", "imap", "pop", "webmail"];

/** A domain's public mail setup. mailAliases maps a host name that handles mail to what it is an alias of. */
type MailSetup = { domain: string; addresses: string[]; mx: string[]; spf: string; mailAliases: [host: string, target: string][]; contacts: string[] };

const isWebName = ({ domain }: MailSetup, name: string) => name === domain || name === `www.${domain}`;

/** The mail server's name in an MX answer like "10 mail.example.com", empty for the "no mail" answer. */
const mxTarget = (answer: string) => (answer.split(" ")[1] ?? "").toLowerCase();

async function aliasesOf(hosts: string[]): Promise<MailSetup["mailAliases"] | null> {
  const found = await Promise.all(hosts.map(async (host) => ({ host, targets: await lookupRecords(host, "CNAME") })));
  if (found.some(({ targets }) => targets === null)) return null;
  return found.flatMap(({ host, targets }) => targets!.map((target): [string, string] => [host, target.toLowerCase()]));
}

async function mailSetupOf(domain: string, contacts: string[]): Promise<MailSetup | null> {
  const [addresses, mxAnswers, txt] = await Promise.all([lookupRecords(domain, "A"), lookupRecords(domain, "MX"), lookupRecords(domain, "TXT")]);
  if (!addresses || !mxAnswers || !txt) return null;
  const mx = mxAnswers.map(mxTarget);
  const ownTargets = mx.filter((target) => target.endsWith(`.${domain}`));
  const mailAliases = await aliasesOf([...new Set([...MAIL_HOSTS.map((name) => `${name}.${domain}`), ...ownTargets])]);
  if (!mailAliases) return null;
  const spf = txt.find((value) => value.toLowerCase().startsWith("v=spf1")) ?? "";
  // Our own address is left out: once the website has moved there, nothing can still depend on it being the old one.
  const oldAddresses = addresses.filter((address) => address !== VERCEL_A);
  return { domain, addresses: oldAddresses, mx, spf: spf.toLowerCase(), mailAliases, contacts: contacts.map((contact) => contact.toLowerCase()) };
}

function spfAllowsTheAddress({ domain, spf, addresses }: MailSetup): boolean {
  const terms = spf.split(/\s+/);
  const usesAddress = terms.some((term) => [`a`, `a:${domain}`].includes(term.replace(/^\+/, "").replace(/\/\d+$/, "")));
  const listed = terms.map((term) => term.replace(/^\+?ip4:/, "").split("/")[0]);
  return usesAddress && addresses.length > 0 && !addresses.some((address) => listed.includes(address));
}

/** Each way mail depends on the address a launch moves, as a sentence about the record that does. */
const MAIL_RISKS: ((setup: MailSetup) => string[])[] = [
  (setup) => setup.mx.filter((target) => isWebName(setup, target)).map((target) => `Mail for ${setup.domain} is delivered to ${target} (MX).`),
  (setup) => setup.mailAliases.filter(([, target]) => isWebName(setup, target)).map(([host, target]) => `${host} is an alias of ${target} (CNAME).`),
  (setup) => (spfAllowsTheAddress(setup) ? [`The SPF record lets mail be sent from the address of ${setup.domain} (TXT, "a").`] : []),
  (setup) =>
    setup.mx.length === 0 && setup.addresses.length > 0 && setup.contacts.some((contact) => contact.endsWith(`@${setup.domain}`))
      ? [`${setup.domain} has no MX record, so its mail goes to the website's address.`]
      : [],
];

/** Whether moving the domain's website would disturb its email. */
export async function emailCheck(domain: string, contacts: string[]): Promise<{ check: EmailCheck; reasons: string[] }> {
  const setup = await mailSetupOf(domain, contacts);
  if (!setup) return { check: "unknown", reasons: [] };
  const now = setup.addresses.length ? ` ${domain} is now at ${setup.addresses.join(", ")}.` : "";
  const reasons = MAIL_RISKS.flatMap((risk) => risk(setup)).map((reason) => `${reason}${now}`);
  return { check: reasons.length ? "at-risk" : "safe", reasons };
}

const SNAPSHOT_QUERIES: [prefix: string, types: RecordType[]][] = [
  ["", ["A", "AAAA", "MX", "TXT", "NS"]],
  ["www.", ["CNAME", "A", "AAAA"]],
  ...[...MAIL_HOSTS, "autodiscover"].map((name): [string, RecordType[]] => [`${name}.`, ["CNAME", "A"]]),
  ["_dmarc.", ["TXT"]],
];

/** The domain's public records as text. Null when a lookup failed, or the bare domain already points at us. */
export async function snapshot(domain: string): Promise<string | null> {
  const queries = SNAPSHOT_QUERIES.flatMap(([prefix, types]) => types.map((type) => ({ name: `${prefix}${domain}`, type })));
  const answers = await Promise.all(queries.map(async ({ name, type }) => ({ name, type, values: await lookupRecords(name, type) })));
  if (answers.some(({ values }) => values === null)) return null;
  if (answers.some(({ name, type, values }) => name === domain && type === "A" && values!.includes(VERCEL_A))) return null;
  const lines = answers.flatMap(({ name, type, values }) => values!.map((value) => `${name} ${type} ${value}`));
  return [`# ${domain} ${new Date().toISOString()}`, ...lines].join("\n");
}
