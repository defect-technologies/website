import { NextResponse, type NextRequest } from "next/server";
import { connectResultOf } from "@/lib/domainConnectResult";

const SLUG = /^[a-z0-9-]{1,80}$/;

/** Where an owner's DNS provider sends them back after they approve or decline their records. The state is the site. */
export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const slug = params.get("state") ?? "";
  const result = connectResultOf({ status: params.get("status") ?? undefined, error: params.get("error") ?? undefined });
  const portal = new URL("/portal", request.nextUrl.origin);
  if (SLUG.test(slug)) portal.searchParams.set("site", slug);
  portal.searchParams.set("connect", result);
  return NextResponse.redirect(portal);
}
