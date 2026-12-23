import { NextResponse } from "next/server";
import { cronRoute } from "@/server/alerts/cronRoute";
import { openFlags, openFyis } from "@/server/bots/flags";
import { sendDigest } from "@/server/flags/notify";
import { pipeline } from "@/server/pipeline";

/** Vercel Cron calls this at 7 PM Pacific (02:00 UTC; 6 PM in winter) with `Authorization: Bearer $CRON_SECRET`. */
export const GET = cronRoute("cron-digest", async () => {
  const [open, fyis, { rows }] = await Promise.all([openFlags(), openFyis(), pipeline()]);
  const waiting = rows.filter((row) => row.place.cause === "yours_to_answer").map((row) => row.business);
  return NextResponse.json(await sendDigest(open, fyis, waiting));
});
