import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { planHasEnded } from "@/lib/cancellation";
import { db } from "../db/client";
import { businesses, clientSites, editorLinks, type ClientSite } from "../db/schema";
import { env } from "../env";
import { answeringUrl } from "../sites/siteAddress";
import { canEditSite } from "../sites/siteEditors";
import { canSignSiteTokens, signSiteToken } from "../sites/siteKeys";
import { signInLinkSender } from "./linkSender";

export const LINK_MINUTES = 10;
/** How long the token handed to the client site lives. It only travels in the redirect, never in an email. */
const ENTER_SECONDS = 60;

const hash = (code: string) => createHash("sha256").update(code).digest("hex");

/** Whether defect.tech can sign anyone into a client's editor. Founders need only this; emailed links also need the sender. */
export function editorReady(): boolean {
  return canSignSiteTokens();
}

export function linksReady(): boolean {
  return signInLinkSender().ready && canSignSiteTokens();
}

/**
 * The URL site-kit's /edit/enter route accepts: an HS256 token signed with that
 * site's own key, naming who signs in (owner, editor or founder) and this one site.
 */
export async function enterUrl(site: Pick<ClientSite, "slug" | "url" | "businessId">, email: string): Promise<string> {
  const token = await signSiteToken({ slug: site.slug, type: "sign-in", subject: email, lifetime: `${ENTER_SECONDS}s` });
  if (!token) throw new Error("There is no editor key for this site. See EDITOR_MASTER_SECRET in .env.example.");
  const url = new URL("/edit/enter", await answeringUrl(site));
  url.searchParams.set("token", token);
  return url.toString();
}

/** What the owner calls their site: "G Studio Website", or its address when it has no business on file. */
export function siteName(businessName: string | null, url: string): string {
  return businessName ? `${businessName} Website` : new URL(url).host;
}

async function businessNameOf(businessId: string | null): Promise<string | null> {
  if (!businessId) return null;
  const [row] = await (await db()).select({ name: businesses.businessName }).from(businesses).where(eq(businesses.id, businessId));
  return row?.name || null;
}

/** Stores a new one-time code for the site's owner, or one of its editors, and emails the link. Throws if the email service refuses it. */
export async function emailSignInLink(site: Pick<ClientSite, "id" | "url" | "ownerEmail" | "businessId">, to = site.ownerEmail) {
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_MINUTES * 60 * 1000);
  await (await db()).insert(editorLinks).values({ codeHash: hash(code), siteId: site.id, email: to, expiresAt });
  const url = new URL("/edit/open", env.siteUrl());
  url.searchParams.set("code", code);
  const name = siteName(await businessNameOf(site.businessId), site.url);
  const askAgainAt = to === site.ownerEmail ? new URL("/edit", await answeringUrl(site)).toString() : new URL("/portal/sign-in", env.siteUrl()).toString();
  await signInLinkSender().send({ to, siteName: name, editUrl: askAgainAt, url: url.toString(), expiresInMinutes: LINK_MINUTES });
}

/** forOwner says whether a new link can go to the owner in one click. An editor asks for one from the portal instead. */
export type LinkState = { state: "ready"; siteName: string } | { state: "used" | "expired"; slug: string; forOwner: boolean } | { state: "unknown" };

type InspectedLink = { siteId: string; usedAt: Date | null; expiresAt: Date; email: string; ownerEmail: string; url: string; slug: string; businessName: string | null; planEndsAt: Date | null };

async function stateOf(link: InspectedLink): Promise<LinkState> {
  const spent = { slug: link.slug, forOwner: link.email === link.ownerEmail };
  // A new link would open nothing either, so they are sent to the portal, which says the plan has ended.
  if (planHasEnded(link)) return { state: "expired", slug: link.slug, forOwner: false };
  if (link.usedAt) return { state: "used", ...spent };
  const stillAllowed = await canEditSite({ id: link.siteId, ownerEmail: link.ownerEmail }, link.email);
  if (link.expiresAt <= new Date() || !stillAllowed) return { state: "expired", ...spent };
  return { state: "ready", siteName: siteName(link.businessName, link.url) };
}

/** Looks at a link without using it, so an email scanner opening the page doesn't spend it. */
export async function inspectSignInLink(code: string): Promise<LinkState> {
  if (!code) return { state: "unknown" };
  const [link] = await (await db())
    .select({
      siteId: editorLinks.siteId,
      usedAt: editorLinks.usedAt,
      expiresAt: editorLinks.expiresAt,
      email: editorLinks.email,
      ownerEmail: clientSites.ownerEmail,
      url: clientSites.url,
      slug: clientSites.slug,
      businessName: businesses.businessName,
      planEndsAt: businesses.planEndsAt,
    })
    .from(editorLinks)
    .innerJoin(clientSites, eq(editorLinks.siteId, clientSites.id))
    .leftJoin(businesses, eq(clientSites.businessId, businesses.id))
    .where(eq(editorLinks.codeHash, hash(code)));
  return link ? stateOf(link) : { state: "unknown" };
}

/**
 * Marks the link used and returns the client site's sign-in URL, or null if the
 * link is unknown, used, expired, or the person it went to can't edit the site anymore.
 */
export async function spendSignInLink(code: string): Promise<string | null> {
  if (!code) return null;
  const database = await db();
  const [used] = await database
    .update(editorLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(editorLinks.codeHash, hash(code)), isNull(editorLinks.usedAt), gt(editorLinks.expiresAt, new Date())))
    .returning({ siteId: editorLinks.siteId, email: editorLinks.email });
  if (!used) return null;
  const [found] = await database
    .select({ site: clientSites, planEndsAt: businesses.planEndsAt })
    .from(clientSites)
    .leftJoin(businesses, eq(clientSites.businessId, businesses.id))
    .where(eq(clientSites.id, used.siteId));
  if (!found || planHasEnded(found) || !(await canEditSite(found.site, used.email))) return null;
  return enterUrl(found.site, used.email);
}

/** b•••@g.studio: enough for the owner to recognize their address, too little for a stranger to learn it. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}

