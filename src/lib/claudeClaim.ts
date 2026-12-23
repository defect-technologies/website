/** A flag worker session ends within 60 minutes; a claim older than this has no session behind it any more. */
export const STALE_CLAIM_MS = 75 * 60 * 1000;

const CLAIM_TIME = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/;

export const claimStartedAt = (note: string): string | undefined => CLAIM_TIME.exec(note)?.[0];

export function isStaleClaim(note: string, now = Date.now()): boolean {
  const started = claimStartedAt(note);
  return Boolean(started) && now - new Date(started as string).getTime() > STALE_CLAIM_MS;
}

/** An open flag's reviewer says where it is with Claude: "" not handed over, a founder's email handed and waiting, "claude" claimed. */
export type ClaudeState = "unhanded" | "queued" | "working" | "stalled" | "outdated";

export function claudeState({ reviewer, note, updatedAt }: { reviewer: string; note: string; updatedAt: Date }, now = Date.now()): ClaudeState {
  if (reviewer.includes("@")) return "queued";
  if (reviewer !== "claude") return "unhanded";
  if (!isStaleClaim(note, now)) return "working";
  return updatedAt.getTime() <= new Date(claimStartedAt(note) as string).getTime() ? "stalled" : "outdated";
}
