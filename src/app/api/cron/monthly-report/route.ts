import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { sendMonthlyReports } from "@/server/reports/monthlyReport";

export const maxDuration = 300;

/**
 * Vercel Cron calls this on the 1st to the 7th of each month at 16:00 UTC with `Authorization: Bearer $CRON_SECRET`.
 * A report that already went out is skipped, so the later days only retry the ones still missing.
 */
export const GET = cronRoute("cron-monthly-report", async () => {
  const outcomes = await sendMonthlyReports();
  return NextResponse.json(outcomes, { status: Object.values(outcomes).includes("failed") ? 500 : 200 });
});
