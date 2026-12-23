import "server-only";
import { takeSlots } from "../attempts";
import { emailFounders } from "./notify";

const DAY_MINUTES = 24 * 60;

async function emailOrGiveBack(subject: string, body: string, release: () => Promise<void>) {
  try {
    await emailFounders(subject, body);
  } catch (error) {
    await release();
    throw error;
  }
}

/** One email a day for each topic. It never throws, so what the visitor asked for carries on when the email can't go. */
export async function tellFoundersOncePerDay(topic: string, subject: string, body: string): Promise<void> {
  try {
    const slot = await takeSlots([{ bucket: `notice|${topic}`, limit: 1, minutes: DAY_MINUTES }]);
    if (slot.ok) await emailOrGiveBack(subject, body, slot.release);
  } catch (error) {
    console.error(`[notice] ${topic}`, error);
  }
}
