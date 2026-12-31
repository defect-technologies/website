import "server-only";
import { and, eq } from "drizzle-orm";
import { BOARD_LETTERS } from "@/lib/boards";
import type { PathDone } from "@/lib/businessPath";
import type { Step } from "@/lib/ladder";
import { isTest } from "@/lib/testBusiness";
import { db } from "./db/client";
import { inboundRequests, type Business } from "./db/schema";
import { boardFacts, presentReviews, type PipelineRow } from "./pipeline";

async function askedUs(business: Business): Promise<boolean> {
  if (business.source === "request") return true;
  const [request] = await (await db())
    .select({ id: inboundRequests.id })
    .from(inboundRequests)
    .where(and(eq(inboundRequests.businessId, business.id), eq(inboundRequests.kind, "request"), eq(inboundRequests.status, "accepted")))
    .limit(1);
  return Boolean(request);
}

/** How the business came to us, as the name of its first step. */
async function startLabel(business: Business): Promise<string> {
  if (isTest(business)) return "Test made";
  if (await askedUs(business)) return "Requested";
  return business.source === "queued" ? "Added" : "Found";
}

/** What is on record for each step of a business's path. Check counts only for the site it has now. */
export async function pathFacts({ business, place }: PipelineRow): Promise<{ step: Step; start: string; setUp: string; done: PathDone }> {
  const [start, boards, reviews] = await Promise.all([startLabel(business), boardFacts(), presentReviews()]);
  const letter = boards.get(business.id)?.decided?.chosenLetter ?? "";
  return {
    // A test has its launch where others pay, so one that is ready to launch stands there.
    step: isTest(business) && place.step === "setting_up" ? "send" : place.step,
    start,
    setUp: isTest(business) ? "Launch" : "Paid",
    done: {
      start: true,
      design: (BOARD_LETTERS as readonly string[]).includes(letter),
      build: Boolean(business.previewUrl || business.siteUrl),
      check: reviews.get(business.id) === "approved",
      paid: Boolean(isTest(business) ? business.launchedAt : business.paidAt),
      live: business.stage === "live" || Boolean(business.launchedAt),
    },
  };
}
