import { NextResponse } from "next/server";
import { DEPLOYED_COMMIT } from "@/lib/errorReport";
import { hasBearer } from "@/server/auth/bearer";
import { env } from "@/server/env";

/** GET /api/engine/version: the commit the live site was built from, so the laptop knows when a fix is live. */
export async function GET(request: Request) {
  if (!hasBearer(request, env.engineToken())) return NextResponse.json({ error: "Wrong or missing ENGINE_TOKEN." }, { status: 401 });
  return NextResponse.json({ commit: DEPLOYED_COMMIT });
}
