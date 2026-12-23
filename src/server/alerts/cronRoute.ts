import "server-only";
import { NextResponse } from "next/server";
import { hasBearer } from "../auth/bearer";
import { env } from "../env";

const PING_TIMEOUT_MS = 5_000;

/**
 * Tells Healthchecks how a run went, so a founder hears when a cron fails or stops running. Only the check's name is
 * sent. A check that doesn't exist yet is created. Without HC_PING_KEY nothing is sent.
 */
async function ping(slug: string, ok: boolean) {
  const key = env.healthchecksPingKey();
  if (!key) return;
  try {
    await fetch(`https://hc-ping.com/${key}/${slug}${ok ? "" : "/fail"}?create=1`, { cache: "no-store", signal: AbortSignal.timeout(PING_TIMEOUT_MS) });
  } catch (error) {
    console.error(`[cron] ping for ${slug} failed`, (error as Error).name);
  }
}

/**
 * Every cron route: Vercel Cron's bearer token is checked, the work runs, and its outcome is reported. Any answer that
 * is not OK, and any throw, counts as a failed run.
 */
export function cronRoute(slug: string, handler: () => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    if (!hasBearer(request, env.cronSecret())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
      const response = await handler();
      await ping(slug, response.ok);
      return response;
    } catch (error) {
      await ping(slug, false);
      throw error;
    }
  };
}
