import "server-only";
import type { Bot } from "@/lib/bots";
import { STUDIO_DOMAIN } from "@/lib/coldSender";
import type { LaunchRecord } from "@/lib/launchRecords";
import { everFlagged, raiseFlag } from "../bots/flags";
import type { Business } from "../db/schema";
import { launchDomainOf, launchHostOf } from "../integrations/domain";
import { connected, emailCheck, snapshot, type EmailCheck } from "../integrations/domainRecords";
import { businessById, updateBusiness } from "../leads/businesses";

const isStudioHost = (host: string) => host.endsWith(`.${STUDIO_DOMAIN}`);

async function logged(what: string, lead: Business, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    console.error(`[domain] ${what} failed for ${lead.slug}`, error);
  }
}

async function saveSnapshot(lead: Business) {
  const domain = launchDomainOf(lead);
  if (!domain || isStudioHost(domain)) return;
  const saved = (await businessById(lead.id))?.dnsBackup ?? "";
  if (saved.includes(`# ${domain} `)) return;
  const records = await snapshot(domain);
  if (records) await updateBusiness(lead.id, { dnsBackup: [saved, records].filter(Boolean).join("\n\n") });
}

/** Keeps a copy of the domain's records from before we change them. Never overwrites and never throws. */
export async function backUpDomain(lead: Business): Promise<void> {
  await logged("The backup", lead, () => saveSnapshot(lead));
}

async function checkFreeAddress(lead: Business, records: LaunchRecord[]) {
  if (await connected(records)) return;
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: `${lead.businessName}'s free web address isn't set up yet`,
    needs: "fix",
    ask: "Add its records in Cloudflare (proxy off).",
    fixer: "either",
    topic: "domain",
    urgent: false,
    options: [],
    details: records.map((record) => `${record.type} ${record.host} ${record.value}`).join("\n"),
  });
}

/** One card for each lead, however often the check runs: a closed card stays closed, and founders are emailed once. */
async function raiseMailCard(lead: Business, reasons: string[]) {
  const headline = `Move ${lead.businessName}'s email before their web address changes`;
  if (await everFlagged(lead.id, headline)) return;
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline,
    needs: "fix",
    ask: "Point their mail at the old server by its own name or IP, after the owner agrees in writing.",
    fixer: "either",
    topic: "domain",
    urgent: true,
    options: [],
    details: reasons.join("\n"),
  });
}

/** Whether moving the domain would disturb its email. When it would, founders get the card, because the owner is told we'll move it first. */
export async function mailCheck(lead: Business, domain: string): Promise<EmailCheck> {
  const { check, reasons } = await emailCheck(domain, [lead.email, lead.ownerEmail]);
  if (check === "at-risk") await logged("The email card", lead, () => raiseMailCard(lead, reasons));
  return check;
}

async function checkMail(lead: Business, domain: string, records: LaunchRecord[]) {
  if (!(await connected(records))) await mailCheck(lead, domain);
}

/** After a launch: back up, then tell founders about mail that depends on the address, or a free address with no DNS. */
export async function prepareDomain(lead: Business, records: LaunchRecord[]): Promise<void> {
  await backUpDomain(lead);
  const host = launchHostOf(lead);
  await logged("The check after the launch", lead, () => (isStudioHost(host) ? checkFreeAddress(lead, records) : checkMail(lead, host, records)));
}
