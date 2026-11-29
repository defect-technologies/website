import { z } from "zod";

export const ROUTINE_NAME_LIMIT = 100;

/** What the admin shows for a run whose bot gave no name. */
export const UNNAMED_ROUTINE = "A run without a name";

const Heartbeat = z.object({ routine: z.string().trim().min(1).max(ROUTINE_NAME_LIMIT) });

export type CheckIn = { routine: string; problem: string | null };

function textOf(body: unknown): string {
  const routine = typeof body === "object" && body !== null ? (body as { routine?: unknown }).routine : body;
  return typeof routine === "string" ? routine.trim() : "";
}

/**
 * Reads the name of the run from what a bot sent with its heartbeat. A bot that reaches the admin with its key is
 * running, so its check-in counts whatever it sent: a name that is too long is cut, and a body with no name gets a
 * standard one. `problem` says what was wrong, for the bot to correct.
 */
export function checkInFrom(body: unknown): CheckIn {
  const parsed = Heartbeat.safeParse(body);
  if (parsed.success) return { routine: parsed.data.routine, problem: null };
  return { routine: textOf(body).slice(0, ROUTINE_NAME_LIMIT) || UNNAMED_ROUTINE, problem: z.prettifyError(parsed.error) };
}
