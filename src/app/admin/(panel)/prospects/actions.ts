"use server";

import { revalidatePath } from "next/cache";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { suppressProspect } from "@/server/prospects";

export async function suppressProspectAction(form: FormData) {
  const founder = await requireFounder();
  const id = String(form.get("id") ?? "");
  const removed = /^[0-9a-f-]{36}$/i.test(id) ? await suppressProspect(id) : null;
  if (removed) await record(founder.email, "deleted and blocked a prospect", { detail: removed.businessName || removed.website });
  revalidatePath("/admin", "layout");
}
