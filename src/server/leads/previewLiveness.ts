import "server-only";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { answerOf, type PreviewAnswer } from "@/lib/previewLiveness";
import type { Stage } from "@/lib/stages";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { updateBusiness } from "./businesses";
import { retireGonePreview } from "./gonePreview";

/** Before an email, a few seconds; a visitor on /p/<code> waits less, and an unanswered check lets them through. */
export const SEND_CHECK_MS = 8_000;
export const VISIT_CHECK_MS = 3_000;

/** Asks the preview's address itself. Vercel answers a deleted deployment with 410 and an unknown one with 404. */
export async function askPreview(previewUrl: string, timeoutMs = SEND_CHECK_MS): Promise<PreviewAnswer> {
  try {
    const response = await fetch(previewUrl, { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    return answerOf(response.status, response.headers.get("x-vercel-error"));
  } catch (error) {
    return { state: "unreachable", why: (error as Error).message };
  }
}

/** Checks the lead's preview and records the check. A gone one is retired at once (gonePreview.ts). */
export async function checkLeadPreview(lead: Business, actor: string, timeoutMs = SEND_CHECK_MS): Promise<PreviewAnswer> {
  if (lead.previewGoneAt) return { state: "gone", why: `a check found it gone on ${lead.previewGoneAt.toISOString().slice(0, 10)}` };
  const answer = await askPreview(lead.previewUrl, timeoutMs);
  await updateBusiness(lead.id, { previewCheckedAt: new Date() });
  if (answer.state === "gone") await retireGonePreview(lead, actor, answer.why);
  return answer;
}

/** Leads whose preview someone may open: an owner we may email or have emailed, or a client being set up. A live site has its own project. */
const CHECKED_STAGES: Stage[] = ["new", "preview_built", "sent", "clicked", "replied", "paid"];

const SWEEP_SIZE = 40;
const SWEEP_AT_ONCE = 6;

/** The previews checked longest ago, never-checked first. */
async function previewsToCheck(limit: number): Promise<Business[]> {
  return (await db())
    .select()
    .from(businesses)
    .where(and(ne(businesses.previewUrl, ""), isNull(businesses.previewGoneAt), eq(businesses.vercelProjectId, ""), inArray(businesses.stage, CHECKED_STAGES)))
    .orderBy(sql`${businesses.previewCheckedAt} asc nulls first`, asc(businesses.createdAt))
    .limit(limit);
}

export type SweepResult = { checked: number; gone: string[]; unreachable: number };

/**
 * Checks a batch of previews, a few at a time, so a preview Vercel deleted is found before anyone emails or opens it.
 * The half-hourly sync runs it (api/cron/sync).
 */
export async function sweepPreviews(actor: string, limit = SWEEP_SIZE): Promise<SweepResult> {
  const leads = await previewsToCheck(limit);
  const result: SweepResult = { checked: 0, gone: [], unreachable: 0 };
  for (let start = 0; start < leads.length; start += SWEEP_AT_ONCE) {
    const batch = leads.slice(start, start + SWEEP_AT_ONCE);
    const answers = await Promise.all(batch.map((lead) => checkLeadPreview(lead, actor)));
    answers.forEach((answer, index) => tally(result, batch[index], answer));
  }
  return result;
}

function tally(result: SweepResult, lead: Business, answer: PreviewAnswer) {
  result.checked += 1;
  if (answer.state === "gone") result.gone.push(lead.businessName);
  if (answer.state === "unreachable") result.unreachable += 1;
}

/** Who the activity log names for a preview a check found gone. */
export const PREVIEW_CHECKER = "preview check";

/** Whether an owner opening their link should see the rebuilding page. A check that gets no answer lets them through. */
export async function goneForVisitor(lead: Business): Promise<boolean> {
  if (lead.previewGoneAt) return true;
  if (!lead.previewUrl) return false;
  return (await checkLeadPreview(lead, PREVIEW_CHECKER, VISIT_CHECK_MS)).state === "gone";
}
