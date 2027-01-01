import { NextResponse, type NextRequest } from "next/server";
import { EVENTS_PATH } from "@/lib/measuredVisit";

type Area = { prefix: string; cookie: string; publicPaths: string[]; signIn: string };

/** The founders' admin. Owners sign in on their own sites, so /edit here has no session. */
/** A browser fetches a web app manifest without the session's cookie, and it names only the app and its icons. */
const ADMIN_MANIFEST = "/admin/manifest.webmanifest";

const AREAS: Area[] = [
  { prefix: "/admin", cookie: "defect_admin", publicPaths: ["/admin/sign-in", ADMIN_MANIFEST], signIn: "/admin/sign-in" },
  /** Student designers sign in on the same page, with their own session cookie. */
  { prefix: "/designer", cookie: "defect_designer", publicPaths: [], signIn: "/admin/sign-in" },
];

/** Browsers signed in as a founder or a designer, or marked at /not-counted. */
const OUR_COOKIES = ["defect_admin", "defect_designer", "defect_not_counted"];

/** The two addresses PostHog's script posts events to. */
const EVENT_ENDPOINT = /^\/(?:e|i\/v0\/e)\/?$/;

/**
 * Hands a visitor's events to PostHog from our own address, since ad blockers stop requests to PostHog's. Our cookies
 * stay here: the browser adds the session cookies to every request, and PostHog must never get them. Our own visits
 * are answered and dropped.
 */
function passEventsOn(request: NextRequest) {
  const endpoint = request.nextUrl.pathname.slice(EVENTS_PATH.length);
  if (request.method !== "POST" || !EVENT_ENDPOINT.test(endpoint)) return new NextResponse(null, { status: 404 });
  if (OUR_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.json({ status: "Ok" });
  const target = new URL(`${endpoint}${request.nextUrl.search}`, process.env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com");
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  headers.set("host", target.host);
  return NextResponse.rewrite(target, { request: { headers } });
}

/**
 * An early, cheap check: no session cookie, no page. It does not verify the
 * cookie. The real check (a verified token for an allowed founder) is
 * requireFounder (requireDesigner for /designer), which each page, action, and route calls itself,
 * because a layout does not run again on client navigation.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path.startsWith(`${EVENTS_PATH}/`)) return passEventsOn(request);
  const area = AREAS.find((candidate) => path.startsWith(candidate.prefix));
  const isPublic = area?.publicPaths.some((publicPath) => path.startsWith(publicPath));
  if (area && !isPublic && !request.cookies.has(area.cookie)) {
    return NextResponse.redirect(new URL(area.signIn, request.url));
  }
  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/relay/:path*", "/admin/:path*", "/designer/:path*", "/designer", "/edit/:path*", "/edit", "/portal/:path*", "/portal"],
};
