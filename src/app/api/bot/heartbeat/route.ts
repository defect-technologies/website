import { checkInFrom, ROUTINE_NAME_LIMIT } from "@/lib/heartbeat";
import { botRoute } from "@/server/bots/http";
import { reloadReminder } from "@/server/bots/instructions";
import { recordHeartbeat } from "@/server/bots/keys";

const HOW_TO_SEND = `This check-in was counted. Next time send {"routine": "<the routine's name>"}, with a name of ${ROUTINE_NAME_LIMIT} characters or fewer.`;

/**
 * Called at the end of every routine run, even an idle one, so a stalled bot shows in the admin. A bot that gets here
 * with its key is running, so the check-in counts whatever body came with it: a refused one made a running bot look
 * stalled. The answer and the log say what was wrong with the body, and the answer tells a bot on old instructions to
 * load the new ones.
 */
export const POST = botRoute(async ({ key, request }) => {
  const { routine, problem } = checkInFrom(await request.json().catch(() => null));
  await recordHeartbeat(key.id, routine);
  const reload = await reloadReminder(key.bot);
  const reminder = reload ? { newInstructions: reload } : {};
  if (!problem) return { ok: true, ...reminder };
  console.warn(`[bot api] The ${key.bot} bot's heartbeat had no usable routine name. ${problem}`);
  return { ok: true, problem, fix: HOW_TO_SEND, ...reminder };
});
