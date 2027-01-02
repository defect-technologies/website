import "server-only";
import { and, desc, eq, gte, inArray, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { actorLabel, type Bot, type FlagStatus } from "@/lib/bots";
import { FIXERS, FLAG_NEEDS, FLAG_TOPICS, headlineProblem, READY_TO_SEND, type FlagTopic } from "@/lib/flags";
import type { Stage } from "@/lib/stages";
import { record } from "../activity";
import { db } from "../db/client";
import { activity, businesses, flags, type BotKey, type Business, type Flag } from "../db/schema";
import { businessById } from "../leads/businesses";
import { alertFounders } from "../flags/notify";
import { actorOf, BotError } from "./http";

const OLD_SHAPE_HELP =
  'Flags have a new shape: {"headline": "<one plain sentence, 80 characters at most>", "needs": "decision" | "fix" | "nothing", "ask": "<the question, or the step to take>", "options": ["<answer>", "<answer>"], "fixer": "either" | "brendan" | "boris" | "claude", "topic": "<topic>", "urgent": false, "details": "<what happened and what you did>", "leadId": "<id>", "link": "<thread link>"}.';

export const FlagBody = z
  .object({
    headline: z
      .string({ error: OLD_SHAPE_HELP })
      .trim()
      .min(1)
      .superRefine((headline, context) => {
        const problem = headlineProblem(headline);
        if (problem) context.addIssue({ code: "custom", message: `Rewrite the headline: ${problem}. Say what's wrong the way you'd tell a business owner.` });
      }),
    needs: z.enum(FLAG_NEEDS),
    ask: z.string().trim().max(300).default(""),
    options: z.array(z.string().trim().min(1).max(60)).max(3).default([]),
    fixer: z.enum(FIXERS).default("either"),
    topic: z.enum(FLAG_TOPICS).default("other"),
    urgent: z.boolean().default(false),
    details: z.string().trim().max(4000).default(""),
    leadId: z.uuid().optional(),
    link: z.url().optional(),
  })
  .superRefine((flag, context) => {
    if (flag.needs === "decision" && flag.options.length < 2) context.addIssue({ code: "custom", path: ["options"], message: "A decision needs 2 or 3 answers for the founder to pick from." });
    if (flag.needs !== "nothing" && !flag.ask) context.addIssue({ code: "custom", path: ["ask"], message: "Say what you need: the question for a decision, or the step to take for a fix." });
  });
export type NewFlag = z.infer<typeof FlagBody>;

const priorityOf = (flag: Pick<NewFlag, "needs" | "urgent">) => (flag.urgent ? "urgent" : flag.needs === "nothing" ? "fyi" : "review");

const stamp = (by: string) => `${actorLabel(by)}, ${new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" })}`;

/** `ownCard` merges a report only into a card with the same headline, never into another on its topic. */
type Merging = { ownCard?: boolean };

/** The same bot's open card about the same thing: a report never rewrites what another bot raised. */
async function openCardFor(bot: Bot, businessId: string | null, flag: NewFlag, { ownCard }: Merging): Promise<Flag | null> {
  const sameHeadline = eq(flags.headline, flag.headline);
  const sameTopic = ownCard || flag.topic === "other" ? undefined : eq(flags.topic, flag.topic);
  const about = businessId ? and(eq(flags.businessId, businessId), or(sameTopic, sameHeadline)) : and(isNull(flags.businessId), sameHeadline, eq(flags.link, flag.link ?? ""));
  const [card] = await (await db())
    .select()
    .from(flags)
    .where(and(eq(flags.bot, bot), eq(flags.status, "open"), about))
    .orderBy(desc(flags.at))
    .limit(1);
  return card ?? null;
}

/** Whether this lead ever had a card with this headline, open or resolved. */
export async function everFlagged(businessId: string, headline: string): Promise<boolean> {
  const [flag] = await (await db())
    .select({ id: flags.id })
    .from(flags)
    .where(and(eq(flags.businessId, businessId), eq(flags.headline, headline)))
    .limit(1);
  return Boolean(flag);
}

/** The newest report says what's true now, so it replaces the card's text; the earlier ones stay in details. */
async function mergeInto(existing: Flag, flag: NewFlag, by: string): Promise<Flag> {
  const urgent = existing.priority === "urgent" || flag.urgent;
  const [merged] = await (await db())
    .update(flags)
    .set({
      headline: flag.headline,
      needs: flag.needs,
      ask: flag.ask,
      options: flag.options,
      fixer: flag.fixer,
      reviewer: existing.reviewer === "claude" ? "claude" : "",
      priority: priorityOf({ needs: flag.needs, urgent }),
      details: `${existing.details}\n\n${stamp(by)}:\n${flag.details}`.trim(),
      link: flag.link ?? existing.link,
      reports: existing.reports + 1,
      updatedAt: new Date(),
    })
    .where(eq(flags.id, existing.id))
    .returning();
  return merged;
}

async function insertFlag(bot: Bot, businessId: string | null, flag: NewFlag, by: string): Promise<Flag> {
  const [created] = await (await db())
    .insert(flags)
    .values({
      bot,
      businessId,
      priority: priorityOf(flag),
      headline: flag.headline,
      needs: flag.needs,
      ask: flag.ask,
      options: flag.options,
      fixer: flag.fixer,
      topic: flag.topic,
      details: flag.details ? `${stamp(by)}:\n${flag.details}` : "",
      link: flag.link ?? "",
    })
    .returning();
  return created;
}

/** Emails both founders about a card that just became urgent. False when there was nothing to send or the send failed. */
async function alertIfNewlyUrgent(saved: Flag, existing: Flag | null): Promise<boolean> {
  if (saved.priority !== "urgent" || existing?.priority === "urgent") return false;
  return alertFounders(saved).then(
    () => true,
    (error) => {
      console.error("[flags] alert", error);
      return false;
    },
  );
}

/** Opens a card, or adds to the same bot's open one. Urgent cards email both founders. */
export async function raiseFlag(bot: Bot, businessId: string | null, flag: NewFlag, merging: Merging = {}): Promise<{ flag: Flag; merged: boolean; alerted: boolean }> {
  const by = actorOf({ bot } as BotKey);
  const existing = await openCardFor(bot, businessId, flag, merging);
  const saved = existing ? await mergeInto(existing, flag, by) : await insertFlag(bot, businessId, flag, by);
  await record(by, existing ? "added to a flag" : "flagged", { businessId, detail: flag.headline, priority: saved.priority as "urgent" | "review" | "fyi" });
  return { flag: saved, merged: Boolean(existing), alerted: await alertIfNewlyUrgent(saved, existing) };
}

async function flaggableLead(key: BotKey, id: string): Promise<Business> {
  const lead = await businessById(id);
  if (!lead) throw new BotError(404, "No lead has that ID.");
  if (!key.stages.includes(lead.stage)) throw new BotError(403, `This lead is at stage ${lead.stage}, which belongs to another bot. If the founders still need to hear from you, send the flag again without leadId and name the business in details.`);
  return lead;
}

export async function createFlag(key: BotKey, body: NewFlag) {
  if (body.topic === "preview-review") throw new BotError(403, "Only the preview runner raises preview-review flags. Pick another topic.");
  if (body.topic === "stop-request") throw new BotError(403, "Only the mail sync raises stop-request flags. Use client-waiting.");
  if (body.topic === "customer-error") throw new BotError(403, "Only the website raises customer-error flags. Use other.");
  const lead = body.leadId ? await flaggableLead(key, body.leadId) : null;
  const { flag, merged } = await raiseFlag(key.bot as Bot, lead?.id ?? null, body);
  return { ok: true, flagId: flag.id, merged, ...(merged ? { note: "Added to your open flag on this lead." } : {}) };
}

export async function hasOpenFlagOn(businessId: string, topic: FlagTopic): Promise<boolean> {
  const [flag] = await (await db())
    .select({ id: flags.id })
    .from(flags)
    .where(and(eq(flags.businessId, businessId), eq(flags.topic, topic), eq(flags.status, "open")))
    .limit(1);
  return Boolean(flag);
}

/** Closes the lead's open flags on these topics because what they were about has cleared. */
export async function closeFlagsOn(businessId: string, topics: FlagTopic[], reason: string, by: string, headline?: string) {
  const onlyThatCard = headline ? eq(flags.headline, headline) : undefined;
  const closed = await (await db())
    .update(flags)
    .set({ status: "closed", note: reason, reviewer: by, resolvedAt: new Date() })
    .where(and(eq(flags.businessId, businessId), inArray(flags.topic, topics), eq(flags.status, "open"), onlyThatCard))
    .returning({ id: flags.id });
  if (closed.length) await record(by, "closed a flag", { businessId, detail: reason });
}

/**
 * A card about no lead is found by its whole headline. A lead's card is found by the lead and the headline's ending,
 * so a business renamed since then still matches and another business with the same name does not.
 */
export type HeadlinedCards = { businessId: null; headline: string } | { businessId: string; headlineEnding: string };

const thoseCards = (cards: HeadlinedCards) =>
  cards.businessId === null ? and(isNull(flags.businessId), eq(flags.headline, cards.headline)) : and(eq(flags.businessId, cards.businessId), like(flags.headline, `%${cards.headlineEnding}`));

/** Closes these open cards because what they were about has cleared. */
export async function closeFlagsHeadlined(cards: HeadlinedCards, reason: string, by: string) {
  const closed = await (await db())
    .update(flags)
    .set({ status: "closed", note: reason, reviewer: by, resolvedAt: new Date() })
    .where(and(thoseCards(cards), eq(flags.status, "open")))
    .returning({ businessId: flags.businessId });
  for (const { businessId } of closed) await record(by, "closed a flag", { businessId, detail: reason });
}

export const CloseBody = z.object({ reason: z.string().trim().min(1).max(500) });

const isOverseer = (key: BotKey) => (key.bot as Bot) === "overseer";

const ANSWERS_LISTED_MS = 14 * 24 * 60 * 60 * 1000;

/** A founder's answer is for the bot that owns the lead now, or for the raiser when the flag is about no lead. */
function answerBelongsTo(key: BotKey, flag: Flag, leadStage: Stage | null): boolean {
  if (isOverseer(key)) return true;
  if (!flag.businessId) return flag.bot === key.bot;
  return leadStage !== null && key.stages.includes(leadStage);
}

async function leadStageOf(flag: Flag): Promise<Stage | null> {
  return flag.businessId ? ((await businessById(flag.businessId))?.stage ?? null) : null;
}

/**
 * POST /flags/:id/close: a bot closes its own open flag (the Overseer, any) once it no longer needs a founder,
 * or says it has acted on the founder's answer to a flag.
 */
export async function closeFlagForBot(key: BotKey, id: string, { reason }: z.infer<typeof CloseBody>) {
  const { flag } = await flagForBot(key, id);
  if (flag.status === "answered") return passOnAnswer(key, flag, reason);
  if (flag.status !== "open") throw new BotError(409, `That flag is already ${flag.status}.`);
  await resolveFlag(flag.id, "closed", reason, actorOf(key));
  return { ok: true };
}

async function passOnAnswer(key: BotKey, flag: Flag, reason: string) {
  if (!answerBelongsTo(key, flag, await leadStageOf(flag))) throw new BotError(403, "Another bot owns this lead now, so the answer is for that bot.");
  const [closed] = await (await db())
    .update(flags)
    .set({ status: "closed", note: `${flag.note}\n\nDone: ${reason}` })
    .where(and(eq(flags.id, flag.id), eq(flags.status, "answered")))
    .returning({ id: flags.id });
  if (!closed) throw new BotError(409, "That flag was closed a moment ago.");
  await record(actorOf(key), "passed on a founder's answer", { businessId: flag.businessId, detail: reason });
  return { ok: true };
}

/** The decisions a founder made in the last 14 days that this bot now has to act on. */
async function answeredForOwner(key: BotKey) {
  const rows = await (await db())
    .select({ flag: flags })
    .from(flags)
    .leftJoin(businesses, eq(flags.businessId, businesses.id))
    .where(
      and(
        eq(flags.status, "answered"),
        eq(flags.needs, "decision"),
        gte(flags.resolvedAt, new Date(Date.now() - ANSWERS_LISTED_MS)),
        or(inArray(businesses.stage, key.stages), and(isNull(flags.businessId), eq(flags.bot, key.bot))),
      ),
    )
    .orderBy(desc(flags.at))
    .limit(200);
  return { flags: rows.map(({ flag }) => flag) };
}

/** Each bot reads its own flags, and the answers for the leads it owns now; the Overseer reads all of them. */
export async function listFlags(key: BotKey, status?: FlagStatus) {
  if (status === "answered" && !isOverseer(key)) return answeredForOwner(key);
  const conditions = and(isOverseer(key) ? undefined : eq(flags.bot, key.bot), status ? eq(flags.status, status) : undefined);
  const rows = await (await db()).select().from(flags).where(conditions).orderBy(desc(flags.at)).limit(200);
  return { flags: rows };
}

async function mayRead(key: BotKey, flag: Flag): Promise<boolean> {
  if (isOverseer(key) || flag.bot === key.bot) return true;
  const wasForTheOwner = flag.status === "answered" || (flag.status === "closed" && flag.needs === "decision");
  return wasForTheOwner && answerBelongsTo(key, flag, await leadStageOf(flag));
}

export async function flagForBot(key: BotKey, id: string): Promise<{ flag: Flag }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BotError(404, "No flag has that ID.");
  const [flag] = await (await db()).select().from(flags).where(eq(flags.id, id));
  if (!flag || !(await mayRead(key, flag))) throw new BotError(404, "No flag of yours has that ID.");
  return { flag };
}

export async function activitySince(key: BotKey, since: Date) {
  if (!isOverseer(key)) throw new BotError(403, "Only the Overseer reads the whole activity log.");
  const rows = await (await db())
    .select({ at: activity.at, actor: activity.actor, action: activity.action, detail: activity.detail, priority: activity.priority, business: businesses.businessName, leadId: activity.businessId })
    .from(activity)
    .leftJoin(businesses, eq(activity.businessId, businesses.id))
    .where(gte(activity.at, since))
    .orderBy(desc(activity.at))
    .limit(500);
  return { activity: rows };
}

export type FlagRow = { flag: Flag; businessName: string | null };

/**
 * The runner's question whether a preview is good enough for the first email, once that email went out or the owner
 * paid. It asks about nothing then, but it kept a paying client at "Waits for you" (Sunshine Pool Covers, 30 December).
 */
const askedTooLate = and(eq(flags.bot, "runner"), sql`${flags.options} ->> 0 = ${READY_TO_SEND}`, or(isNotNull(businesses.firstSentAt), isNotNull(businesses.paidAt)))!;

/** Open cards that need a founder: urgent first, then oldest first. FYIs wait for the digest. */
export async function openFlags(): Promise<FlagRow[]> {
  return (await db())
    .select({ flag: flags, businessName: businesses.businessName })
    .from(flags)
    .leftJoin(businesses, eq(flags.businessId, businesses.id))
    .where(and(eq(flags.status, "open"), ne(flags.needs, "nothing"), sql`(${askedTooLate}) is not true`))
    .orderBy(sql`${flags.priority} = 'urgent' desc`, flags.at);
}

export async function openFyis(): Promise<FlagRow[]> {
  return (await db())
    .select({ flag: flags, businessName: businesses.businessName })
    .from(flags)
    .leftJoin(businesses, eq(flags.businessId, businesses.id))
    .where(and(eq(flags.status, "open"), eq(flags.needs, "nothing")))
    .orderBy(flags.at);
}

export async function resolvedFlags(limit = 20): Promise<FlagRow[]> {
  return (await db())
    .select({ flag: flags, businessName: businesses.businessName })
    .from(flags)
    .leftJoin(businesses, eq(flags.businessId, businesses.id))
    .where(ne(flags.status, "open"))
    .orderBy(desc(flags.resolvedAt))
    .limit(limit);
}


export async function resolveFlag(id: string, status: Exclude<FlagStatus, "open">, note: string, reviewer: string) {
  const [flag] = await (await db()).update(flags).set({ status, note, reviewer, resolvedAt: new Date() }).where(eq(flags.id, id)).returning();
  if (flag) await record(reviewer, `${status} a flag`, { businessId: flag.businessId, detail: note || flag.headline });
  return flag ?? null;
}
