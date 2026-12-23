import "server-only";
import { ownerOfStage } from "@/lib/bots";
import { botNotWorking } from "@/lib/botWatch";
import { lastCheckIns } from "../bots/watch";
import { askFounder, cardName } from "./founderCards";
import type { IncomingEmail } from "./gmail";
import type { Lead } from "./received";

/** A reply moves a lead we emailed to replied, which the caller's copy of the lead does not show yet. */
const stageAfterReply = ({ stage }: Lead) => (stage === "sent" || stage === "clicked" ? "replied" : stage);

async function noBotWillAnswer(lead: Lead): Promise<boolean> {
  if (lead.founderAnswers) return true;
  const bot = ownerOfStage(stageAfterReply(lead));
  return bot !== null && botNotWorking(await lastCheckIns(), bot, new Date());
}

/** Emails the founders at once about a reply that no bot is going to answer. */
export async function tellFoundersIfTheirs(lead: Lead, email: IncomingEmail) {
  try {
    if (!(await noBotWillAnswer(lead))) return;
    await askFounder(lead, {
      headline: `${cardName(lead)} replied`,
      ask: "Answer them in Inbox. No bot will.",
      details: `${email.from} wrote: ${email.body.slice(0, 500).trim()}`,
    });
  } catch (error) {
    console.error("[mail] telling the founders about a reply", error);
  }
}
