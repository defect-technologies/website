/** What the engine's note says to a founder at a terminal. It names a page the admin no longer has. */
const ADVICE = /\s*Kept in Leads[\s\S]*$/;

const NO_WORDS = "The runner looked at their site and found no reason for a new one.";

/** Why the runner skipped a build, as the end of a sentence that starts with "because", and the runner's own words. */
export function skipReason(verdict: string): { because: string; words: string } {
  const because = /made with AI/i.test(verdict) ? "their site was made with AI" : "their site is already good";
  return { because, words: verdict.replace(ADVICE, "").trim() || NO_WORDS };
}
