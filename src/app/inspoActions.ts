"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_INSPO_BYTES, MAX_INSPO_NOTE } from "@/lib/inspo";
import { inspoEditor, isInspoUpload, noteInspo, removeInspo, saveInspo } from "@/server/boards/inspo";

type Result = { ok: true } | { ok: false; message: string };

const LeadId = z.uuid();
const Uploaded = z.object({ leadId: LeadId, url: z.url({ protocol: /^https$/ }), size: z.number().int().positive().max(MAX_INSPO_BYTES) });
const Note = z.object({ leadId: LeadId, id: z.uuid(), note: z.string().trim().max(MAX_INSPO_NOTE) });
const Removed = z.object({ leadId: LeadId, id: z.uuid() });

const NOT_ALLOWED: Result = { ok: false, message: "Sign in again, as a founder or as this business's designer." };

function refresh() {
  revalidatePath("/admin", "layout");
  revalidatePath("/designer", "layout");
}

/** Records a photo the browser just uploaded to Blob, once we've checked it landed in this lead's folder. */
export async function saveInspoAction(input: z.input<typeof Uploaded>): Promise<Result> {
  const parsed = Uploaded.safeParse(input);
  if (!parsed.success || !isInspoUpload(parsed.data.url, parsed.data.leadId)) return { ok: false, message: "That photo didn't come through. Try it again." };
  const by = await inspoEditor(parsed.data.leadId);
  if (!by) return NOT_ALLOWED;
  try {
    await saveInspo({ businessId: parsed.data.leadId, url: parsed.data.url, size: parsed.data.size }, by);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Couldn't save that photo." };
  }
  refresh();
  return { ok: true };
}

export async function noteInspoAction(input: z.input<typeof Note>): Promise<Result> {
  const parsed = Note.safeParse(input);
  if (!parsed.success) return { ok: false, message: `Keep the note under ${MAX_INSPO_NOTE} characters.` };
  if (!(await inspoEditor(parsed.data.leadId))) return NOT_ALLOWED;
  await noteInspo(parsed.data.id, parsed.data.leadId, parsed.data.note);
  refresh();
  return { ok: true };
}

export async function removeInspoAction(input: z.input<typeof Removed>): Promise<Result> {
  const parsed = Removed.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That photo is already gone." };
  const by = await inspoEditor(parsed.data.leadId);
  if (!by) return NOT_ALLOWED;
  await removeInspo(parsed.data.id, parsed.data.leadId, by);
  refresh();
  return { ok: true };
}
