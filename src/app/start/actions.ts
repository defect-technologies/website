"use server";

import { headers } from "next/headers";
import { checkRequest, type RequestErrors } from "@/lib/requestForm";
import { createFormRequest, formIsBusy, hashAddress } from "@/server/inbound/requests";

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

/** Bots fill the hidden field or post faster than anyone types. They're told it went through, so they don't retry. */
function looksAutomated(form: FormData) {
  const elapsed = Number(form.get("elapsed"));
  return Boolean(form.get("company")) || !Number.isFinite(elapsed) || elapsed < FASTEST_HUMAN_MS;
}

export async function submitRequest(_previous: RequestFormState, form: FormData): Promise<RequestFormState> {
  const checked = checkRequest(form);
  if (!checked.ok) return { state: "invalid", errors: checked.errors };
  const request = checked.values;
  if (looksAutomated(form)) return { state: "sent", email: request.email };
  const ipHash = hashAddress(await clientAddress());
  if (await formIsBusy(ipHash)) return { state: "busy" };
  await createFormRequest(request, ipHash);
  return { state: "sent", email: request.email };
}
