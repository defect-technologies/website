import "server-only";
import { desc, eq } from "drizzle-orm";
import { actorLabel } from "@/lib/bots";
import { db } from "./db/client";
import { activity, businesses, type Activity } from "./db/schema";
import { deciders } from "./designers/people";
import { buildsToday, spentToday } from "./runner/jobs";
import { activePause, runnerSettings } from "./runner/settings";

export type ActivityRow = Activity & { businessName: string | null; actorName?: string };

/** The newest entries in the activity log, or with `actor` only what that person did. */
export async function recentActivity(limit = 300, actor?: string): Promise<ActivityRow[]> {
  const rows = await (await db())
    .select({ entry: activity, businessName: businesses.businessName })
    .from(activity)
    .leftJoin(businesses, eq(activity.businessId, businesses.id))
    .where(actor ? eq(activity.actor, actor) : undefined)
    .orderBy(desc(activity.at))
    .limit(limit);
  const named = await actorNames();
  return rows.map(({ entry, businessName }) => ({ ...entry, businessName, actorName: named(entry.actor) }));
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
