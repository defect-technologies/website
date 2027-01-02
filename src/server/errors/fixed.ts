import "server-only";
import { and, eq, gte, isNull } from "drizzle-orm";
import { record } from "../activity";
import { takeSlots } from "../attempts";
import { db } from "../db/client";
import { customerErrorPeople, customerErrors, type Flag } from "../db/schema";
import { emailReady, sendPlainEmail } from "../editor/linkSender";
import { env } from "../env";
import { CLAUDE } from "../flags/claudeQueue";
import { emailFounders } from "../flags/notify";
import { hasPortalAccess } from "../sites/clientSites";

/** After this long, a note about one failed click is a puzzle and not news. */
const TELL_WITHIN_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MINUTES = 24 * 60;

export const FIXED_SUBJECT = "We fixed the problem you ran into";

/** Only about the fix. A word of promotion would make this a commercial email under CAN-SPAM. */
export function fixedText(portal: string): string {
  return [
    "Hi,",
    "",
    "Something on our side broke while you were using your Defect Technologies portal. We've fixed it.",
    "",
    `If you didn't get to finish what you were doing, you can try again now and it should work: ${portal}`,
    "",
    "If it still doesn't work, reply to this email and we'll help.",
    "",
    "We're sorry about that.",
    "",
    "Warmly,",
    "The Defect Technologies team",
    "hello@defect.tech",
  ].join("\n");
}

const markTold = async (id: string, toldAt: Date | null) => (await db()).update(customerErrorPeople).set({ toldAt }).where(eq(customerErrorPeople.id, id));

/** Someone still has an account with us, and hears about a fix once a day at most. */
const shouldTell = async (email: string) => (await hasPortalAccess(email)) && (await takeSlots([{ bucket: `fixed-note|${email}`, limit: 1, minutes: DAY_MINUTES }])).ok;

/** Marked before it goes, so a second report of one fix can't send the email twice. */
async function tell(person: { id: string; email: string }): Promise<boolean> {
  await markTold(person.id, new Date());
  if (!(await shouldTell(person.email))) return false;
  try {
    await sendPlainEmail({ to: person.email, subject: FIXED_SUBJECT, text: fixedText(new URL("/portal", env.siteUrl()).toString()) });
    return true;
  } catch (error) {
    await markTold(person.id, null);
    console.error("[errors] A fix note wasn't sent", error);
    return false;
  }
}

async function tellPeople(errorId: string, now: Date): Promise<number> {
  if (!emailReady()) return 0;
  const recent = gte(customerErrorPeople.lastAt, new Date(now.getTime() - TELL_WITHIN_MS));
  const people = await (await db())
    .select({ id: customerErrorPeople.id, email: customerErrorPeople.email })
    .from(customerErrorPeople)
    .where(and(eq(customerErrorPeople.errorId, errorId), isNull(customerErrorPeople.toldAt), recent));
  let told = 0;
  for (const person of people) told += Number(await tell(person));
  return told;
}

const toldWords = (told: number) => `${told === 1 ? "One client was" : `${told} clients were`} told by email.`;

/**
 * Called once the laptop has seen the fix running on the live site. The people it happened to get an email, and the
 * founders read what changed.
 */
export async function errorFixed(flag: Flag, commit: string, now = new Date()): Promise<void> {
  const [error] = await (await db()).update(customerErrors).set({ fixedAt: now, fixCommit: commit }).where(eq(customerErrors.flagId, flag.id)).returning({ id: customerErrors.id });
  if (!error) return;
  const told = await tellPeople(error.id, now);
  await record(CLAUDE, "put a fix live", { detail: `${commit.slice(0, 7)}. ${toldWords(told)}` });
  const change = `https://github.com/defect-technologies/website/commit/${commit}`;
  await emailFounders(`Claude fixed it: ${flag.headline}`, [flag.note, toldWords(told), `What changed: ${change}`].join("\n\n")).catch((failure) => console.error("[errors] tell founders", failure));
}

/** Claude couldn't put a fix live, so the founders hear now and not in the evening digest: the customer's page is still broken. */
async function errorHandedBack(flag: Flag): Promise<void> {
  await emailFounders(`Needs you: ${flag.headline}`, [flag.note, `Answer it here: ${env.siteUrl()}/admin#flag-${flag.id}`].join("\n\n")).catch((failure) => console.error("[errors] tell founders", failure));
}

/** What follows Claude's report on a customer's error. Without a live commit, nobody is told that it's fixed. */
export async function tellAboutError(flag: Flag, commit: string | undefined): Promise<void> {
  if (flag.status !== "fixed") return errorHandedBack(flag);
  if (commit) await errorFixed(flag, commit);
}
