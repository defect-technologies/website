import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { sendNextApprovedEmail } from "@/server/outreach/autoSend";

/** Vercel Cron calls this every few minutes with `Authorization: Bearer $CRON_SECRET`. It sends one due email at most. */
export const GET = cronRoute("cron-outreach", async () => {
  const outcome = await sendNextApprovedEmail();
  return NextResponse.json(outcome, { status: "failed" in outcome ? 500 : 200 });
});
