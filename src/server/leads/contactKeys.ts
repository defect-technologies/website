import "server-only";
import { ownedDomainOf, SHARED_WEBSITE_HOSTS, type DomainClues } from "@/lib/ownedDomain";
import { domainOf } from "../mail/mime";

/** Email providers anyone can sign up to. Matching or blocking one of these by domain would tie every Gmail user together. */
export const SHARED_MAIL_DOMAINS = new Set(
  (
    "gmail.com googlemail.com yahoo.com ymail.com rocketmail.com hotmail.com outlook.com live.com msn.com icloud.com me.com mac.com aol.com aim.com " +
    "comcast.net att.net sbcglobal.net bellsouth.net swbell.net ameritech.net prodigy.net pacbell.net verizon.net frontier.com frontiernet.net charter.net " +
    "roadrunner.com rr.com socal.rr.com cox.net earthlink.net optonline.net windstream.net centurylink.net q.com juno.com netzero.net mail.com gmx.com zoho.com " +
    "proton.me protonmail.com"
  ).split(" "),
);

export const isSharedMailDomain = (domain: string) => SHARED_MAIL_DOMAINS.has(domain) || domain.endsWith(".rr.com");

/** The one domain whose mail belongs to this business: its own website's. An email address's domain alone never counts. */
export function matchDomainOf(lead: DomainClues): string | null {
  const own = ownedDomainOf(lead);
  return own && !isSharedMailDomain(own) ? own : null;
}

/** Each lead by its own domain. A domain that two leads claim says nothing about which one wrote, so it matches neither. */
export function leadsByDomain<Lead extends DomainClues>(leads: Lead[]): Map<string, Lead> {
  const claims = new Map<string, Lead[]>();
  for (const lead of leads) {
    const domain = matchDomainOf(lead);
    if (domain) claims.set(domain, [...(claims.get(domain) ?? []), lead]);
  }
  return new Map([...claims].filter(([, claimants]) => claimants.length === 1).map(([domain, [lead]]) => [domain, lead]));
}

export type Contact = { email: string; website?: string | null; placeId?: string | null };

/**
 * What one business's opt-out blocks: its company email domain, or only its exact address when that's at a shared provider
 * like Gmail, plus its own website and its Google place. Any one match keeps the business from being emailed again.
 */
export function contactKeys({ email, website, placeId }: Contact): string[] {
  const address = email.trim().toLowerCase();
  const mailDomain = domainOf(address);
  const site = domainOf(website ?? "");
  const keys = [
    mailDomain && (isSharedMailDomain(mailDomain) ? address : mailDomain),
    site && !SHARED_WEBSITE_HOSTS.has(site) ? site : "",
    placeId ? `place:${placeId}` : "",
  ];
  return [...new Set(keys.filter(Boolean))];
}

export const isBlocked = (blocked: Set<string>, contact: Contact) => contactKeys(contact).some((key) => blocked.has(key));

/** A key saved before opt-outs knew about shared providers: a bare "gmail.com" that would block every Gmail user. */
export const isSharedDomainKey = (key: string) => isSharedMailDomain(key);
