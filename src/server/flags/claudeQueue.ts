import "server-only";
import { and, eq, like, or } from "drizzle-orm";
import { claudeState, type ClaudeState } from "@/lib/claudeClaim";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, flags, type Flag } from "../db/schema";
import { fixPrompt } from "./fixPrompt";

/**
 * Flags a founder handed to Claude are worked on by a Claude Code session on the studio's machine, which polls for them
 * (engine/ops/flag_worker.py). A claimed flag carries reviewer "claude" and the time it started in its note, so the
 * review queue can say Claude is on it. No migration: both are existing columns.
 */
export const CLAUDE = "claude";

const CLAIMABLE: ClaudeState[] = ["queued", "stalled"];

export interface ClaudeFlag {
  id: string;
  headline: string;
  ask: string;
  topic: string;
  link: string;
  details: string;
  lead: { id: string; slug: string; name: string; website: string; stage: string } | null;
  prompt: string;
}

/** Open flags a founder handed to Claude that no session has claimed, or whose session never reported back, oldest first. */
export async function waitingClaudeFlags(): Promise<ClaudeFlag[]> {
  const rows = await (await db())
    .select({ flag: flags, lead: businesses })
    .from(flags)
    .leftJoin(businesses, eq(flags.businessId, businesses.id))
    .where(and(eq(flags.status, "open"), eq(flags.fixer, CLAUDE)))
    .orderBy(flags.at);
  const waiting = rows.filter(({ flag }) => CLAIMABLE.includes(claudeState(flag)));
  return waiting.map(({ flag, lead }) => ({
    id: flag.id,
    headline: flag.headline || flag.whatHappened,
    ask: flag.ask,
    topic: flag.topic,
    link: flag.link,
    details: flag.details,
    lead: lead ? { id: lead.id, slug: lead.slug, name: lead.businessName, website: lead.website, stage: lead.stage } : null,
    prompt: fixPrompt(flag, lead?.businessName ?? null),
  }));
}

/** Marks a handed flag as Claude's. False when it's gone, resolved, not handed over or claimed by a session that may still be running. */
export async function claimClaudeFlag(id: string): Promise<boolean> {
  const database = await db();
  const [current] = await database.select({ reviewer: flags.reviewer, note: flags.note, updatedAt: flags.updatedAt }).from(flags).where(eq(flags.id, id));
  const stalledClaim = current && claudeState(current) === "stalled" ? and(eq(flags.reviewer, CLAUDE), eq(flags.note, current.note), eq(flags.updatedAt, current.updatedAt)) : undefined;
  const now = new Date();
  const [claimed] = await database
    .update(flags)
    .set({ reviewer: CLAUDE, note: `Claude started on this ${now.toISOString()}.`, updatedAt: now })
    .where(and(eq(flags.id, id), eq(flags.status, "open"), eq(flags.fixer, CLAUDE), or(like(flags.reviewer, "%@%"), stalledClaim)))
    .returning({ id: flags.id, businessId: flags.businessId });
  if (!claimed) return false;
  await record(CLAUDE, "started on a flag", { businessId: claimed.businessId, detail: id });
  return true;
}

export type ClaudeOutcome = "fixed" | "needs_founder";

/** Claude's result: fixed closes the flag; needs_founder hands it back to either founder with Claude's reason. Null once the flag is no longer Claude's. */
export async function reportClaudeFlag(id: string, outcome: ClaudeOutcome, summary: string): Promise<Flag | null> {
  const values =
    outcome === "fixed"
      ? { status: "fixed" as const, note: summary, reviewer: CLAUDE, resolvedAt: new Date(), updatedAt: new Date() }
      : { fixer: "either" as const, reviewer: "", note: `Claude handed this back: ${summary}`, updatedAt: new Date() };
  const [flag] = await (await db())
    .update(flags)
    .set(values)
    .where(and(eq(flags.id, id), eq(flags.status, "open"), eq(flags.reviewer, CLAUDE)))
    .returning();
  if (flag) await record(CLAUDE, outcome === "fixed" ? "fixed a flag" : "handed a flag back", { businessId: flag.businessId, detail: summary.slice(0, 500) });
  return flag ?? null;
}

/** Puts an open flag in Claude's queue. A founder does it from the review queue, and the website does it for a customer's error (server/errors). */
export async function handFlagToClaude(id: string, handedBy: string): Promise<void> {
  await (await db()).update(flags).set({ fixer: CLAUDE, reviewer: handedBy, updatedAt: new Date() }).where(and(eq(flags.id, id), eq(flags.status, "open")));
}
