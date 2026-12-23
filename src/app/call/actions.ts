"use server";

import { z } from "zod";
import type { CallDay } from "@/lib/callSlots";
import { filledTrap } from "@/lib/spamTrap";
import { bookCall, callTime } from "@/server/calls/book";
import { holdForReview } from "@/server/inbound/held";
import { currentCallerKey } from "@/server/portal/callerKey";

export type CallField = "start" | "name" | "email" | "business" | "note";

export type CallFormState =
  | { state: "idle" }
  | { state: "booked"; email: string; start: number }
  | { state: "received"; email: string }
  | { state: "invalid"; errors: Partial<Record<CallField, string>> }
  | { state: "taken"; days: CallDay[] }
  | { state: "unavailable" };

const NOTE_LIMIT = 1000;

const CallInput = z.object({
  start: z.coerce.number({ error: "Pick a time for the call." }).int("Pick a time for the call.").positive("Pick a time for the call."),
  name: z.string().trim().min(1, "Enter your name.").max(200),
  email: z.email("Enter an email address like name@example.com.").trim().toLowerCase().max(200),
  business: z.string().trim().max(200).default(""),
  note: z.string().trim().max(NOTE_LIMIT, `Keep it under ${NOTE_LIMIT} characters.`).default(""),
});

function fieldErrors(error: z.ZodError): Partial<Record<CallField, string>> {
  const errors: Partial<Record<CallField, string>> = {};
  for (const issue of error.issues) errors[issue.path[0] as CallField] ??= issue.message;
  return errors;
}

/** A call the site would not book by itself goes to a founder, who confirms the time by email. */
async function hold(call: z.infer<typeof CallInput>, reason: string, cause: "caught" | "overLimit"): Promise<CallFormState> {
  const { email, name, business, note, start } = call;
  const entry = { source: "call" as const, email, name, businessName: business, about: note, body: note, subject: `Call for ${callTime(start)}` };
  return (await holdForReview(entry, reason, cause)) ? { state: "received", email } : { state: "unavailable" };
}

export async function submitCall(_previous: CallFormState, form: FormData): Promise<CallFormState> {
  const parsed = CallInput.safeParse({ ...Object.fromEntries(form), start: form.get("start") ?? "" });
  if (!parsed.success) return { state: "invalid", errors: fieldErrors(parsed.error) };
  if (filledTrap(form)) return hold(parsed.data, "Filled the hidden field", "caught");
  const outcome = await bookCall(parsed.data, await currentCallerKey());
  if (outcome.booked) return { state: "booked", email: parsed.data.email, start: parsed.data.start };
  if (outcome.reason === "limit") return hold(parsed.data, "Over the booking limit", "overLimit");
  return outcome.reason === "taken" ? { state: "taken", days: outcome.days } : { state: "unavailable" };
}
