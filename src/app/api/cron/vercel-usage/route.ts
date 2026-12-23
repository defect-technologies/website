import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { recordVercelUsage } from "@/server/expenses/vercelUsage";

/** Vercel Cron calls this on the 9th of each month, the day after the billing cycle ends, with `Authorization: Bearer $CRON_SECRET`. */
export const GET = cronRoute("cron-vercel-usage", async () => {
  return NextResponse.json(await recordVercelUsage());
});
