import "server-only";
import { eq, or } from "drizzle-orm";
import { bookingRange, CALL_HOURS, callDays, callEnd, isOpenSlot, type CallDay, type Span } from "@/lib/callSlots";
import { keptFor } from "@/lib/keptFor";
import { record } from "../activity";
import { takeSlots, type Cap } from "../attempts";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { keepHandledError } from "../errors/serverErrors";
import { emailFounders } from "../flags/notify";
import { addCall, busyTimes, callSetup, type CallRequest } from "./calendar";

export const CALLS_ACTOR = "defect.tech/call";

/**
 * The busy times that defect.tech/call shows, kept for a minute: the page is opened more often than a calendar
 * changes. Null when the calendars are not set up. A booking reads the calendars again, so two owners cannot get one
 * time, and it drops this copy.
 */
const shownBusyTimes = keptFor(60, async () => {
  const setup = await callSetup();
  return setup ? busyTimes(setup, bookingRange(Date.now())) : null;
});

/** The days and times owners can book now, or null when defect.tech/call can't book and should forward instead. */
export async function openCallDays(now = Date.now()): Promise<CallDay[] | null> {
  try {
    const busy = await shownBusyTimes();
    return busy ? callDays(now, busy) : null;
  } catch (error) {
    console.error("[call]", error);
    await keepHandledError(error, "/call");
    return null;
  }
}

async function businessIdFor(email: string) {
  const [match] = await (await db())
    .select({ id: businesses.id })
    .from(businesses)
    .where(or(eq(businesses.email, email), eq(businesses.ownerEmail, email)))
    .limit(1);
  return match?.id ?? null;
}

export type BookingOutcome = { booked: true } | { booked: false; reason: "taken"; days: CallDay[] } | { booked: false; reason: "limit" | "unavailable" };

const DAY_MINUTES = 24 * 60;
const timeBucket = (start: number) => `call-time|${start}`;

/** The first cap holds the time for two minutes, until the calendar shows it as busy to the next person. */
function callCaps(call: CallRequest, callerKey: string | undefined): Cap[] {
  const perCaller = callerKey ? [{ bucket: `call-caller|${callerKey}`, limit: 3, minutes: DAY_MINUTES }] : [];
  return [
    { bucket: timeBucket(call.start), limit: 1, minutes: 2 },
    ...perCaller,
    { bucket: `call-email|${call.email}`, limit: 2, minutes: 7 * DAY_MINUTES },
    { bucket: "call-day", limit: 6, minutes: DAY_MINUTES },
  ];
}

function refusal(refused: Cap, start: number, now: number, busy: Span[]): BookingOutcome {
  if (refused.bucket !== timeBucket(start)) return { booked: false, reason: "limit" };
  return { booked: false, reason: "taken", days: callDays(now, [...busy, { start, end: callEnd(start) }]) };
}

export function callTime(start: number): string {
  const when = new Date(start).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" });
  return `${when} ${CALL_HOURS.timeZoneName}`;
}

/** The invite holds only our own words, so this is where the founders read who booked and what they wrote. */
async function logBooking(call: CallRequest) {
  const when = callTime(call.start);
  const who = `${call.name} (${call.email})`;
  await record(CALLS_ACTOR, "booked a call", { businessId: await businessIdFor(call.email), detail: [`${who}, ${when}`, call.note].filter(Boolean).join("\n"), priority: "fyi" });
  const body = [`${who} booked a call for ${when}.`, call.business && `Business: ${call.business}`, call.note].filter(Boolean).join("\n\n");
  await emailFounders(`Call booked: ${call.business || call.name}`, body).catch((error) => console.error("[call] tell founders", error));
}

/** Checks the time is still free and the limits have room, then adds the call. Google emails the invite to the owner and Brendan. */
export async function bookCall(call: CallRequest, callerKey?: string, now = Date.now()): Promise<BookingOutcome> {
  const setup = await callSetup();
  if (!setup) return { booked: false, reason: "unavailable" };
  try {
    const busy = await busyTimes(setup, bookingRange(now));
    shownBusyTimes.forget();
    if (!isOpenSlot(call.start, now, busy)) return { booked: false, reason: "taken", days: callDays(now, busy) };
    const slots = await takeSlots(callCaps(call, callerKey));
    if (!slots.ok) return refusal(slots.refused, call.start, now, busy);
    await addCall(setup, call).catch(async (error) => {
      await slots.release();
      throw error;
    });
  } catch (error) {
    console.error("[call]", error);
    await keepHandledError(error, "/call");
    await record(CALLS_ACTOR, "could not book a call", { detail: `${call.email}: ${(error as Error).message}`, priority: "review" });
    return { booked: false, reason: "unavailable" };
  }
  await logBooking(call);
  return { booked: true };
}
