import { NextResponse } from "next/server";
import { NOT_COUNTED_COOKIE } from "@/server/auth/insider";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** A founder opens this once on each device, so their own visits to a preview link aren't counted as the owner's. */
export function GET() {
  const response = new NextResponse("Visits from this browser won't be counted for a year.\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
  response.cookies.set(NOT_COUNTED_COOKIE, "1", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: ONE_YEAR_SECONDS });
  return response;
}
