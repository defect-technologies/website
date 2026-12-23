import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { checkSites } from "@/server/alerts/siteCheck";

export const maxDuration = 300;

/** Vercel Cron calls this every 30 minutes with `Authorization: Bearer $CRON_SECRET`. It answers 500 while any site is down. */
export const GET = cronRoute("cron-site-check", async () => {
  const result = await checkSites();
  return NextResponse.json(result, { status: result.down.length ? 500 : 200 });
});
