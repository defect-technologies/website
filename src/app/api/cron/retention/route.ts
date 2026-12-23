import { NextResponse } from "next/server";
import { hasBearer } from "@/server/auth/bearer";
import { env } from "@/server/env";
import { applyRetention } from "@/server/leads/retention";

export const maxDuration = 300;

/** Vercel Cron calls this once a day with `Authorization: Bearer $CRON_SECRET`. It deletes the previews that are due. */
export async function GET(request: Request) {
  if (!hasBearer(request, env.cronSecret())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await applyRetention(new Date());
  if (result.failed.length) console.error("[retention] not deleted", result.failed);
  return NextResponse.json(result);
}
