import "server-only";
import { decodeJwt, jwtVerify, SignJWT } from "jose";
import { derivedSiteKey, SITE_SLUG } from "@/lib/siteKey";
import { env, isDevelopment } from "../env";

/** site-kit's own fallback under `next dev` with EDITOR_DEV=1, so links work against a local starter. */
const DEV_ONLY_SECRET = "local-development-only-editor-secret";

const oneSharedSecret = () => env.editorSecret() || (isDevelopment ? DEV_ONLY_SECRET : "");

/** Whether there is anything to sign with at all. */
export const canSignSiteTokens = () => Boolean(env.editorMasterSecret() || oneSharedSecret());

/** The string this site holds as its EDITOR_SECRET, or empty when we have none for it. */
export function siteSecret(slug: string): string {
  const master = env.editorMasterSecret();
  if (!master) return oneSharedSecret();
  return env.editorSharedKeySites().includes(slug) ? env.editorSecret() : derivedSiteKey(master, slug);
}

const bytes = (secret: string) => new TextEncoder().encode(secret);

type SiteToken = { slug: string; type: string; subject: string; lifetime: string };

export async function signSiteToken({ slug, type, subject, lifetime }: SiteToken): Promise<string | null> {
  const secret = siteSecret(slug);
  if (!secret) return null;
  return new SignJWT({ site: slug, typ: type }).setProtectedHeader({ alg: "HS256" }).setSubject(subject).setIssuedAt().setExpirationTime(lifetime).sign(bytes(secret));
}

/** The site a token says it is from, which only picks the key it is then checked with. */
function claimedSite(token: string): string | null {
  const { site } = decodeJwt(token);
  return typeof site === "string" && SITE_SLUG.test(site) ? site : null;
}

async function verified(token: string, type: string): Promise<{ site: string; email: string } | null> {
  const site = claimedSite(token);
  const secret = site && siteSecret(site);
  if (!site || !secret) return null;
  const { payload } = await jwtVerify(token, bytes(secret), { algorithms: ["HS256"], requiredClaims: ["sub", "exp"] });
  return payload.typ === type && typeof payload.sub === "string" ? { site, email: payload.sub } : null;
}

/** The site and person a client site's bearer token names, or null when it isn't ours, has expired, or isn't for this. */
export async function verifySiteToken(authorization: string | null, type: string): Promise<{ site: string; email: string } | null> {
  const token = authorization?.replace(/^Bearer /, "");
  if (!token) return null;
  return verified(token, type).catch(() => null);
}
