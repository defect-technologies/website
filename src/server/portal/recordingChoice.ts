import "server-only";
import { eq } from "drizzle-orm";
import { record } from "../activity";
import { db } from "../db/client";
import { settings } from "../db/schema";
import { portalSitesFor } from "../sites/clientSites";

export type RecordingChoice = "agreed" | "declined";

const choiceKey = (email: string) => `portal.recording.${email.trim().toLowerCase()}`;

/** Whether this owner lets us record their visits to the portal and the editor. Without an answer we record nothing. */
export async function recordingChoice(email: string): Promise<RecordingChoice | "unasked"> {
  const [row] = await (await db()).select({ value: settings.value }).from(settings).where(eq(settings.key, choiceKey(email)));
  return row?.value === "agreed" || row?.value === "declined" ? row.value : "unasked";
}

/** Our own customers can agree to be recorded. The editors they invite never signed up with us, so they are never asked. */
export async function ownsASite(email: string): Promise<boolean> {
  return (await portalSitesFor(email)).some((site) => site.role === "owner");
}

/** A new owner's yes from the checkout. An answer they already gave in the portal stands, so a no is never undone. */
export async function agreeAtCheckout(email: string) {
  if (email && (await recordingChoice(email)) === "unasked") await saveRecordingChoice(email, "agreed");
}

/** The row holds the latest answer and its time. The activity log keeps every answer, as our proof of what they agreed to. */
export async function saveRecordingChoice(email: string, choice: RecordingChoice) {
  const answer = { value: choice, updatedAt: new Date(), updatedBy: email };
  await (await db())
    .insert(settings)
    .values({ key: choiceKey(email), ...answer })
    .onConflictDoUpdate({ target: settings.key, set: answer });
  await record(email, choice === "agreed" ? "agreed to the privacy policy and to being recorded" : "said no to being recorded");
}
