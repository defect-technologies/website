import { NextResponse } from "next/server";
import { hasBearer } from "@/server/auth/bearer";
import { env } from "@/server/env";
import { sendMonthlyReports } from "@/server/reports/monthlyReport";

export const maxDuration = 300;

/**
 * Vercel Cron calls this on the 1st to the 7th of each month at 16:00 UTC with `Authorization: Bearer $CRON_SECRET`.
 * A report that already went out is skipped, so the later days only retry the ones still missing.
 */
export async function GET(request: Request) {
  if (!hasBearer(request, env.cronSecret())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sendMonthlyReports());
}
