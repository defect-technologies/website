import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { applyRetention } from "@/server/leads/retention";

export const maxDuration = 300;

/** Vercel Cron calls this once a day with `Authorization: Bearer $CRON_SECRET`. It deletes the previews that are due. */
export const GET = cronRoute("cron-retention", async () => {
  const result = await applyRetention(new Date());
  if (result.failed.length) console.error("[retention] not deleted", result.failed);
  return NextResponse.json(result, { status: result.failed.length ? 500 : 200 });
});
