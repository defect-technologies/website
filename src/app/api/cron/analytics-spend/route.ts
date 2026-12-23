import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { checkAnalyticsSpend } from "@/server/alerts/analyticsSpend";

/** Vercel Cron calls this every morning with `Authorization: Bearer $CRON_SECRET`. */
export const GET = cronRoute("cron-analytics-spend", async () => {
  const spend = await checkAnalyticsSpend();
  return NextResponse.json(spend, { status: spend.failed.length ? 500 : 200 });
});
