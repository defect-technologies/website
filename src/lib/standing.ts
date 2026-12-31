import type { FlagRow } from "@/server/bots/flags";
import type { Business } from "@/server/db/schema";
import type { PipelineRow } from "@/server/pipeline";
import { READY_TO_SEND } from "./flags";
import { causeSpec, type Cause, type Holder } from "./ladder";

/** How one business stands: why it is where it is, who moves it on, and what the bots ask about it. */
export type Standing = {
  cause: Cause;
  holder: Holder;
  /** Questions that hold the business until a founder answers. */
  asked: FlagRow[];
  /** Questions the business has moved past. They are still open, but nothing waits for them. */
  moot: FlagRow[];
  /** The bot that should do the work doesn't run, so a founder has to. */
  botIsOff: boolean;
};

/**
 * The runner's question whether a preview is good enough for the first email has no use once that email went out or the
 * owner paid. It stood alone on the page of a client who had paid, and hid that they had (31 December).
 */
export function isMoot({ flag }: FlagRow, business: Business): boolean {
  return flag.bot === "runner" && flag.options[0] === READY_TO_SEND && Boolean(business.firstSentAt || business.paidAt);
}

/** Nobody holds these on the ladder, but they go on only when a founder finds an address, writes a note or starts them again. */
const NEEDS_A_FOUNDER: Cause[] = ["found_no_email", "found_no_website", "found_idle"];

function holderOf(cause: Cause, botIsOff: boolean): Holder {
  const { holder } = causeSpec(cause);
  const falls = NEEDS_A_FOUNDER.includes(cause) || (botIsOff && holder === "machine");
  return falls ? "you" : holder;
}

export function standingOf(row: PipelineRow, botIsOff = false): Standing {
  // A closed business waits for nobody, so its questions don't hold it.
  const asked = row.place.cause === "asks_you" ? row.flags.filter((flag) => !isMoot(flag, row.business)) : [];
  const moot = row.flags.filter((flag) => !asked.includes(flag));
  const cause = asked.length > 0 ? "asks_you" : row.beneath.cause;
  return { cause, holder: holderOf(cause, botIsOff), asked, moot, botIsOff: botIsOff && causeSpec(cause).holder === "machine" };
}

/** A cause's label said of one business. The labels name groups, so theirs read "Wait for" and "Go out". */
const ofOne = (label: string) => label.replace(/^Wait\b/, "Waits").replace(/^Go\b/, "Goes");

/** The standing in a few words, for a list. */
export function standingWords({ cause, asked, botIsOff }: Standing): string {
  if (botIsOff) return "Waits for you while the bot is off";
  return asked[0]?.flag.headline || ofOne(causeSpec(cause).label);
}
