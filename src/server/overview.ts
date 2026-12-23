import "server-only";
import { count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { actorLabel } from "@/lib/bots";
import { likePattern } from "@/lib/likePattern";
import { db } from "./db/client";
import { activity, businesses, type Activity } from "./db/schema";
import { deciders } from "./designers/people";
import { buildsToday, spentToday } from "./runner/jobs";
import { activePause, runnerSettings } from "./runner/settings";

export type ActivityRow = Activity & { businessName: string | null; actorName?: string };

export const ACTIVITY_PAGE = 100;

/** The entries whose business, action, details or person's name have these words. */
async function matching(words: string, named: (actor: string) => string) {
  if (!words) return undefined;
  const actors = await (await db()).selectDistinct({ actor: activity.actor }).from(activity);
  const theirs = actors.map(({ actor }) => actor).filter((actor) => named(actor).toLowerCase().includes(words.toLowerCase()));
  const pattern = likePattern(words);
  return or(ilike(activity.action, pattern), ilike(activity.detail, pattern), ilike(businesses.businessName, pattern), inArray(activity.actor, theirs));
}

/** One page of the whole activity log, the newest first, and how many entries there are in all. */
export async function searchActivity({ words = "", page = 1 }: { words?: string; page?: number } = {}): Promise<{ rows: ActivityRow[]; total: number }> {
  const database = await db();
  const named = await actorNames();
  const where = await matching(words, named);
  const [rows, [{ total }]] = await Promise.all([
    database
      .select({ entry: activity, businessName: businesses.businessName })
      .from(activity)
      .leftJoin(businesses, eq(activity.businessId, businesses.id))
      .where(where)
      .orderBy(desc(activity.at), desc(activity.id))
      .limit(ACTIVITY_PAGE)
      .offset((page - 1) * ACTIVITY_PAGE),
    database.select({ total: count() }).from(activity).leftJoin(businesses, eq(activity.businessId, businesses.id)).where(where),
  ]);
  return { rows: rows.map(({ entry, businessName }) => ({ ...entry, businessName, actorName: named(entry.actor) })), total };
}

/** Who did something, by name: a founder or designer by their name, a bot by its label. */
async function actorNames(): Promise<(actor: string) => string> {
  const decider = await deciders();
  return (actor) => {
    const person = decider(actor);
    return person.role === "designer" || person.name !== actor ? person.name : actorLabel(actor);
  };
}

export type RunnerDay = { settings: Awaited<ReturnType<typeof runnerSettings>>; built: number; spent: number; pausedUntil: Date | null; stopped: Awaited<ReturnType<typeof runnerSettings>>["stopped"] };

export async function runnerDay(): Promise<RunnerDay> {
  const [settings, built, spent] = await Promise.all([runnerSettings(), buildsToday(), spentToday()]);
  return { settings, built, spent, pausedUntil: activePause(settings), stopped: settings.stopped };
}
