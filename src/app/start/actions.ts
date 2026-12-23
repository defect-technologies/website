"use server";

import { headers } from "next/headers";
import { checkRequest, type RequestErrors } from "@/lib/requestForm";
import { filledTrap } from "@/lib/spamTrap";
import { takeSlots } from "@/server/attempts";
import { holdForReview, type HeldEntry } from "@/server/inbound/held";
import { createFormRequest, formCaps, hashAddress, type FormRequest } from "@/server/inbound/requests";

/** "failed" never comes from the server: the form sets it when the request itself doesn't get through. */
export type RequestFormState =
  | { state: "idle" }
  | { state: "sent"; email: string }
  | { state: "invalid"; errors: RequestErrors }
  | { state: "busy" }
  | { state: "failed" };

/** People take longer than this to fill in the form; scripts that post it straight away don't. */
const FASTEST_HUMAN_MS = 3000;

async function clientAddress() {
  const list = await headers();
  return list.get("x-forwarded-for")?.split(",")[0]?.trim() || list.get("x-real-ip") || "unknown";
}

function trapReason(form: FormData): string | null {
  if (filledTrap(form)) return "Filled the hidden field";
  const elapsed = Number(form.get("elapsed"));
  return Number.isFinite(elapsed) && elapsed >= FASTEST_HUMAN_MS ? null : "Sent faster than a person types";
}

/** A held request is told it went through, so a script doesn't retry and a person isn't turned away. */
async function hold(entry: Partial<HeldEntry> & Pick<HeldEntry, "source" | "email">, reason: string, cause: "caught" | "overLimit"): Promise<RequestFormState> {
  return (await holdForReview(entry, reason, cause)) ? { state: "sent", email: entry.email } : { state: "busy" };
}

async function takeRequest(request: FormRequest, ipHash: string): Promise<RequestFormState> {
  const slots = await takeSlots(formCaps(ipHash));
  if (!slots.ok) return slots.refused.bucket === "start-day" ? hold({ ...request, source: "form", ipHash }, "Over the day's limit", "overLimit") : { state: "busy" };
  try {
    await createFormRequest(request, ipHash);
  } catch (error) {
    await slots.release();
    throw error;
  }
  return { state: "sent", email: request.email };
}

export async function submitRequest(_previous: RequestFormState, form: FormData): Promise<RequestFormState> {
  const checked = checkRequest(form);
  if (!checked.ok) return { state: "invalid", errors: checked.errors };
  const ipHash = hashAddress(await clientAddress());
  const reason = trapReason(form);
  return reason ? hold({ ...checked.values, source: "form", ipHash }, reason, "caught") : takeRequest(checked.values, ipHash);
}
