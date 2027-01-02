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

/** Where PostHog's script posts events and recordings, and where it reads the project's settings. */
const EVENT_ENDPOINT = /^\/(?:e|s|i\/v0\/e)\/?$/;
const SETTINGS_ENDPOINT = /^\/array\/phc_\w+\/config$/;

function postHogHost(method: string, endpoint: string): string | null {
  const host = process.env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com";
  if (method === "POST" && EVENT_ENDPOINT.test(endpoint)) return host;
  return method === "GET" && SETTINGS_ENDPOINT.test(endpoint) ? host.replace(".i.posthog.com", "-assets.i.posthog.com") : null;
}

/**
 * Hands a visitor's events to PostHog from our own address, since ad blockers stop requests to PostHog's. Our cookies
 * stay here: the browser adds the session cookies to every request, and PostHog must never get them. Our own visits
 * are answered and dropped, with settings that keep the recorder off.
 */
function passEventsOn(request: NextRequest) {
  const endpoint = request.nextUrl.pathname.slice(EVENTS_PATH.length);
  const host = postHogHost(request.method, endpoint);
  if (!host) return new NextResponse(null, { status: 404 });
  if (OUR_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.json({ status: "Ok", sessionRecording: false });
  const target = new URL(`${endpoint}${request.nextUrl.search}`, host);
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  headers.set("host", target.host);
  // Client sites' editors send here too, from their own addresses. Their requests carry none of our cookies.
  return NextResponse.rewrite(target, { request: { headers }, headers: { "Access-Control-Allow-Origin": "*" } });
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
