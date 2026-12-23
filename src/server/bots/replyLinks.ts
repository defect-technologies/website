import "server-only";
import { parse } from "tldts";
import { ownedDomainOf } from "@/lib/ownedDomain";
import { isClient } from "@/lib/stages";
import type { Business } from "../db/schema";
import { env } from "../env";
import { callLink, previewLink, welcomeLink } from "../outreach/compose";
import { verifySiteToken } from "../sites/siteKeys";
import { BotError } from "./http";
import { ownerOf } from "./ownerApproval";
import { hasIssuedBillingLink } from "./sites";

/** Where owners change their domain's records, which a client's setup steps may link. */
const DNS_HELP_HOSTS = ["godaddy.com", "namecheap.com", "cloudflare.com", "squarespace.com", "ionos.com", "porkbun.com", "wix.com", "hostinger.com", "bluehost.com", "hover.com", "name.com", "networksolutions.com"];

const BILLING_HOST = "billing.stripe.com";

type Link = { text: string; url: URL };

const FULL_LINK = /(?:https?:\/\/|www\.)[^\s<>"'`()[\]{}]+/giu;
/** A domain written on its own, which mail apps turn into a link. The part around an @ is an address, not a link. */
const BARE_LINK = /(?<![@\p{L}\p{N}_.-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(?![\p{L}\p{N}@-]|\.[\p{L}\p{N}])(?:[/?#:][^\s<>"'`()[\]{}]*)?/gu;
const TRAILING_PUNCTUATION = /[.,;:!?*]+$/;
/** Words that open a sentence and are also domain endings, so "great.It" is a sentence that lost its space. */
const SENTENCE_STARTS = new Set(["Am", "As", "At", "Be", "Best", "By", "Call", "Do", "In", "Is", "It", "Me", "My", "New", "No", "Now", "One", "So", "To", "Us", "We"]);

function linkFrom(text: string): Link | null {
  const trimmed = text.replace(TRAILING_PUNCTUATION, "");
  const url = URL.parse(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  return url && { text: trimmed, url };
}

function isBareDomain(text: string): boolean {
  const trimmed = text.replace(TRAILING_PUNCTUATION, "");
  const [domain] = trimmed.split(/[/?#:]/);
  const lostSpace = domain === trimmed && SENTENCE_STARTS.has(domain.slice(domain.lastIndexOf(".") + 1));
  return !lostSpace && Boolean(parse(domain.toLowerCase()).isIcann);
}

export function urlsIn(body: string): Link[] {
  const full = body.match(FULL_LINK) ?? [];
  const bare = (body.replace(FULL_LINK, " ").match(BARE_LINK) ?? []).filter(isBareDomain);
  return [...full, ...bare].map(linkFrom).filter((link): link is Link => link !== null);
}

const hostName = (address: string) => URL.parse(address.includes("://") ? address : `https://${address}`)?.hostname.replace(/^www\./, "") ?? "";

const isUnder = (host: string, allowed: string) => Boolean(allowed) && (host === allowed || host.endsWith(`.${allowed}`));

function ourHosts(lead: Business | null): string[] {
  const links = lead ? [previewLink(lead), welcomeLink(lead)] : [];
  return [env.siteUrl(), callLink(), ...links].map(hostName);
}

export type LinkContext = { lead: Business | null; to: string };

const isOwner = async (lead: Business, to: string) => (await ownerOf(lead)).trim().toLowerCase() === to.toLowerCase();

/** The one link with a token a bot may send: the owner's own review link for this lead. */
async function isOwnReviewLink({ url }: Link, { lead, to }: LinkContext): Promise<boolean> {
  if (!lead || !ourHosts(lead).includes(hostName(url.href)) || url.pathname !== `/review/${lead.slug}`) return false;
  const verified = await verifySiteToken(url.searchParams.get("token"), "review");
  return verified?.site === lead.slug && verified.email.toLowerCase() === to.toLowerCase() && (await isOwner(lead, to));
}

/** The public portal sign-in, or the billing page this admin made for this lead, to the owner alone. */
async function isAllowedBillingLink({ text, url }: Link, { lead, to }: LinkContext): Promise<boolean> {
  if (!lead) return false;
  if (url.pathname.startsWith("/p/login/")) return true;
  return (await isOwner(lead, to)) && (await hasIssuedBillingLink(lead.id, text));
}

/** A preview or welcome link carries the code of one lead, so it may only go in that lead's email. */
function isAllowedOnOurHost({ url }: Link, lead: Business | null): boolean {
  const [, section, code] = url.pathname.split("/");
  return !["p", "welcome"].includes(section) || code === lead?.linkCode;
}

const withoutScheme = (address: string) => address.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

/** Their old website as we have it, which for a page on a shared host like Facebook allows that page alone. */
function isTheirWebsite({ url }: Link, website: string): boolean {
  const theirs = withoutScheme(website);
  if (!theirs) return false;
  const link = withoutScheme(url.href);
  return link === theirs || ["/", "?", "#"].some((next) => link.startsWith(`${theirs}${next}`));
}

function isTheirs(link: Link, lead: Business): boolean {
  const host = hostName(link.url.href);
  const domains = [hostName(lead.siteUrl), hostName(lead.launchDomain), ownedDomainOf(lead) ?? "", ...(isClient(lead) ? DNS_HELP_HOSTS : [])];
  return domains.some((domain) => isUnder(host, domain)) || isTheirWebsite(link, lead.website);
}

async function mayLink(link: Link, context: LinkContext): Promise<boolean> {
  if (/token=/i.test(link.text)) return isOwnReviewLink(link, context);
  const host = hostName(link.url.href);
  if (host === BILLING_HOST) return isAllowedBillingLink(link, context);
  if (ourHosts(context.lead).some((ours) => isUnder(host, ours))) return isAllowedOnOurHost(link, context.lead);
  return context.lead !== null && isTheirs(link, context.lead);
}

/** Refuses an email with a link a bot may not send. A null lead is someone who is no business yet: our own pages only. */
export async function checkLinks(body: string, context: LinkContext) {
  for (const link of urlsIn(body)) {
    if (!(await mayLink(link, context))) {
      throw new BotError(422, `This email links ${link.url.hostname}, which bots may not send. Take links from the admin API. If the owner needs this link, flag it so a founder sends it.`);
    }
  }
}
