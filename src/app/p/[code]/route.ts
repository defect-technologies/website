import { eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { isOurOwnVisit } from "@/server/auth/insider";
import { db } from "@/server/db/client";
import { businesses, type Business } from "@/server/db/schema";
import { env } from "@/server/env";
import { advanceStage } from "@/server/leads/businesses";
import { goneForVisitor } from "@/server/leads/previewLiveness";

/**
 * The link in every outreach email. It counts the click, then sends the owner
 * on to their preview, or to a page saying it's being rebuilt when Vercel no
 * longer has it. Clicks before the email went out, clicks from anyone signed in
 * as a founder or designer, and clicks from a browser marked at /not-counted are
 * ours and don't count. Some mail filters
 * open links on arrival, so a click shortly after sending can be a scanner rather
 * than the owner.
 */
async function destinationFor(business: Business, request: NextRequest): Promise<string | URL> {
  if (await goneForVisitor(business)) return new URL(`/p/${business.linkCode}/rebuilding`, request.url);
  return business.previewUrl;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const database = await db();
  const [business] = await database.select().from(businesses).where(eq(businesses.linkCode, code));
  if (!business || !(business.previewUrl || business.previewGoneAt)) return NextResponse.redirect(new URL("/", env.siteUrl()));
  if (business.firstSentAt && !(await isOurOwnVisit())) {
    await database
      .update(businesses)
      .set({ clickCount: sql`${businesses.clickCount} + 1`, clickedAt: business.clickedAt ?? new Date() })
      .where(eq(businesses.id, business.id));
    await advanceStage(business.id, "clicked");
  }
  const response = NextResponse.redirect(await destinationFor(business, request));
  response.headers.set("X-Robots-Tag", "noindex");
  response.headers.set("Cache-Control", "no-store");
  return response;
}
