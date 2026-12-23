import { NextResponse } from "next/server";
import { env } from "@/server/env";
import { answeringUrl } from "@/server/sites/siteAddress";
import { clientSite } from "@/server/sites/clientSites";

/**
 * The review link we email. It finds the site's address when it is opened, so it works before and after the owner's
 * domain points at us. The client site checks the token itself, and the address comes from our own database.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const token = new URL(request.url).searchParams.get("token");
  const site = await clientSite((await params).slug);
  if (!token || !site) return NextResponse.redirect(new URL("/portal", env.siteUrl()));
  const url = new URL("/edit/review", await answeringUrl(site));
  url.searchParams.set("token", token);
  return NextResponse.redirect(url, { headers: { "Referrer-Policy": "no-referrer" } });
}
