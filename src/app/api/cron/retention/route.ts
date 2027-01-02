import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { deleteOldErrors } from "@/server/errors/store";
import { applyRetention } from "@/server/leads/retention";

export const maxDuration = 300;

/** Vercel Cron calls this once a day with `Authorization: Bearer $CRON_SECRET`. It deletes the previews that are due, and old error reports. */
export const GET = cronRoute("cron-retention", async () => {
  const now = new Date();
  const result = { ...(await applyRetention(now)), oldErrors: await deleteOldErrors(now) };
  if (result.failed.length) console.error("[retention] not deleted", result.failed);
  return NextResponse.json(result, { status: result.failed.length ? 500 : 200 });
});
