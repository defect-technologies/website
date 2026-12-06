import "server-only";
import type { Bot } from "@/lib/bots";
import { record } from "../activity";
import { waitingBoardFor } from "../boards/store";
import { closeFlagsOn, raiseFlag } from "../bots/flags";
import type { Business } from "../db/schema";
import { activeJobFor } from "../runner/jobs";
import { updateBusiness } from "./businesses";

/** Nobody has been sent this preview and nobody paid, so a new design can take its place without a founder. */
const nobodySawIt = (lead: Business) => !lead.firstSentAt && !lead.paidAt && (lead.stage === "new" || lead.stage === "preview_built");

/**
 * The lead goes back to New without a preview. Boards waiting for a choice, or a build already queued, carry it on;
 * otherwise it is a new lead again and the runner's next free poll builds it.
 */
async function startOver(lead: Business, actor: string, why: string) {
  const carriedOn = Boolean((await waitingBoardFor(lead.id)) ?? (await activeJobFor(lead.id)));
  await updateBusiness(lead.id, { stage: "new", previewUrl: "", previewBuiltAt: null, previewGoneAt: new Date(), ...(carriedOn ? {} : { previewRequestedAt: null }) });
  await closeFlagsOn(lead.id, ["preview-review"], "Closed itself: the preview is gone, so the lead is built again.", actor);
  await record(actor, "found the preview gone and started the lead over", { businessId: lead.id, detail: `${lead.previewUrl}: ${why}` });
}

/** The owner has the link in an email, so a founder decides what they see next. Their /p link shows a rebuilding page until then. */
async function flagForFounder(lead: Business, actor: string, why: string) {
  await updateBusiness(lead.id, { previewGoneAt: new Date() });
  await raiseFlag("runner" satisfies Bot, lead.id, {
    headline: `${lead.businessName}'s preview link opens nothing`,
    needs: "fix",
    ask: "Rebuild their preview from the business page, then email the owner that it's back. Their link opens the new one once it's built.",
    options: [],
    fixer: "either",
    topic: "build",
    urgent: false,
    details: `Vercel no longer has ${lead.previewUrl} (${why}). Until a new preview is built, their link shows a page saying it's being rebuilt and that they can reply to our email.`,
    link: lead.previewUrl,
  });
  await record(actor, "found an emailed preview gone", { businessId: lead.id, detail: `${lead.previewUrl}: ${why}` });
}

/** What happens to a lead once a check finds its preview gone. */
export async function retireGonePreview(lead: Business, actor: string, why: string) {
  if (nobodySawIt(lead)) return startOver(lead, actor, why);
  return flagForFounder(lead, actor, why);
}
