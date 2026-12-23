import { parse } from "tldts";

/** Sites many businesses list as their website, so one business's page there says nothing about the next. */
export const SHARED_WEBSITE_HOSTS = new Set([
  "facebook.com", "m.facebook.com", "instagram.com", "yelp.com", "linktr.ee", "google.com", "sites.google.com",
  "maps.google.com", "tiktok.com", "x.com", "twitter.com", "linkedin.com", "nextdoor.com",
]);

export type DomainClues = { website: string; email?: string; ownerEmail?: string };

function hostOf(website: string): string | null {
  try {
    const host = new URL(website.includes("://") ? website : `https://${website}`).hostname.toLowerCase();
    return host.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

const SHARED_PAGE_KEPT_QUERY = "/profile.php";

/** A shared site's page: its host and path, plus the one query that names a Facebook profile. A bare host names nobody. */
function sharedPageKey(host: string, website: string): string {
  const url = new URL(website.includes("://") ? website : `https://${website}`);
  const path = url.pathname.replace(/\/+$/, "").toLowerCase();
  if (!path) return "";
  const id = path === SHARED_PAGE_KEPT_QUERY ? url.searchParams.get("id") : null;
  return `${host}${path}${id ? `?id=${id}` : ""}`;
}

/** What tells one business's website from another's: its domain, or its own page on a shared site. "" when nothing does. */
export function websiteKey(website: string): string {
  const host = hostOf(website);
  if (!host) return "";
  return SHARED_WEBSITE_HOSTS.has(host) ? sharedPageKey(host, website) : host;
}

const mailDomains = ({ email = "", ownerEmail = "" }: DomainClues) => [email, ownerEmail].map((address) => address.trim().toLowerCase().split("@")[1] ?? "").filter(Boolean);

/**
 * The domain of the business's website when the owner controls it, or null when the site lives on a host they can't
 * point anywhere: a page on a shared site (linktr.ee/…), an address a platform hands out under a suffix the Public
 * Suffix List's private section names (x.wixsite.com, x.square.site), or a subdomain of someone else's domain
 * (x.godaddysites.com, x.squarespace.com). A subdomain counts as theirs only when their email is on that domain too.
 */
export function ownedDomainOf(clues: DomainClues): string | null {
  const host = hostOf(clues.website);
  if (!host || SHARED_WEBSITE_HOSTS.has(host)) return null;
  const parsed = parse(host, { allowPrivateDomains: true });
  if (!parsed.domain || parsed.isIp || parsed.isPrivate) return null;
  if (host !== parsed.domain && !mailDomains(clues).includes(parsed.domain)) return null;
  return host;
}
