import { NextResponse } from "next/server";
import { planHasEnded } from "@/lib/cancellation";
import { enterUrl } from "@/server/editor/signInLinks";
import { env } from "@/server/env";
import { portalSite } from "@/server/portal/context";
import { currentPortalUser } from "@/server/portal/session";
import { isLive } from "@/server/sites/clientSites";

/** Opens the editor on a site the signed-in owner or editor may edit, already signed in as them. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await currentPortalUser();
  if (!user) return NextResponse.redirect(new URL(`/portal/sign-in?site=${encodeURIComponent(slug)}`, env.siteUrl()));
  const site = await portalSite(user, slug);
  if (!site) return NextResponse.redirect(new URL("/portal", env.siteUrl()));
  if (planHasEnded(site)) return NextResponse.redirect(new URL(`/portal/billing?site=${encodeURIComponent(slug)}&problem=ended`, env.siteUrl()));
  // Until the site launches, its address is the preview, which has no editor. The portal shows the launch checklist instead.
  if (!isLive(site)) return NextResponse.redirect(new URL(`/portal?site=${encodeURIComponent(slug)}`, env.siteUrl()));
  return NextResponse.redirect(await enterUrl(site, user.email));
}
