import { parse } from "tldts";
import { STUDIO_DOMAIN } from "./coldSender";
import { SHARED_WEBSITE_HOSTS } from "./ownedDomain";

/** What came of an owner naming the domain they want, as the portal tells them. */
export const DOMAIN_CHOICES = ["saved", "invalid", "ours", "taken", "busy", "by-hand", "no-plan"] as const;
export type DomainChoice = (typeof DOMAIN_CHOICES)[number];

export const isDomainChoice = (value: string | undefined): value is DomainChoice => (DOMAIN_CHOICES as readonly string[]).includes(value ?? "");

/** The host in what someone typed: a bare domain, or an address copied from the browser. */
function typedHost(typed: string): string {
  try {
    const text = typed.trim().toLowerCase();
    return new URL(text.includes("://") ? text : `https://${text}`).hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** A real address that someone can buy: not an IP, and not a page on Facebook or a builder's own domain. */
function canBeOwned(host: string): boolean {
  const parsed = parse(host, { allowPrivateDomains: true });
  return Boolean(parsed.domain && parsed.isIcann) && !SHARED_WEBSITE_HOSTS.has(host);
}

/** The domain an owner typed, or why it can't be theirs. */
export function readDomain(typed: string): { domain: string } | { problem: "invalid" | "ours" } {
  const host = typedHost(typed);
  if (!canBeOwned(host)) return { problem: "invalid" };
  if (host === STUDIO_DOMAIN || host.endsWith(`.${STUDIO_DOMAIN}`)) return { problem: "ours" };
  return { domain: host };
}

/** The domain someone bought, which holds the settings for every name under it. */
export const boughtDomain = (host: string) => parse(host).domain ?? host;

/** What a host is called in its domain's settings: @ for the domain itself, or the part before it. */
export const nameInSettings = (host: string) => parse(host).subdomain || "@";
