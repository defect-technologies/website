import { NextResponse } from "next/server";
import { hasBearer } from "@/server/auth/bearer";
import { env } from "@/server/env";
import { auditUnsentLeads, auditWaitingProspects } from "@/server/leads/auditCleanup";

/**
 * GET /api/engine/prospects/audit?scope=leads|waiting&offset=0&limit=1000: lists unsent leads or waiting email-ready
 * prospects with their stored names and emails for auditing. ENGINE_TOKEN.
 */
export async function GET(request: Request) {
  if (!hasBearer(request, env.engineToken())) return NextResponse.json({ error: "Wrong or missing ENGINE_TOKEN." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope") === "waiting" ? "waiting" : "leads";
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const limit = Math.min(1000, Math.max(1, Number(params.get("limit")) || 500));
  if (scope === "waiting") return NextResponse.json({ scope, rows: await auditWaitingProspects(offset, limit) });
  return NextResponse.json({ scope, rows: await auditUnsentLeads(offset, limit) });
}
