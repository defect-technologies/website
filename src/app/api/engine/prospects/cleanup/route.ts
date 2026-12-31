import { NextResponse } from "next/server";
import { z } from "zod";
import { hasBearer } from "@/server/auth/bearer";
import { env } from "@/server/env";
import { applyContactCleanup, CleanupBatch } from "@/server/leads/auditCleanup";

/**
 * POST /api/engine/prospects/cleanup {updates: [...]}: updates names, emails and lead types on prospects and unsent
 * leads without overwriting Playwright render signals or founder-edited details. ENGINE_TOKEN.
 */
export async function POST(request: Request) {
  if (!hasBearer(request, env.engineToken())) return NextResponse.json({ error: "Wrong or missing ENGINE_TOKEN." }, { status: 401 });
  const parsed = CleanupBatch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const result = await applyContactCleanup(parsed.data.updates);
  return NextResponse.json({ ok: true, ...result });
}
