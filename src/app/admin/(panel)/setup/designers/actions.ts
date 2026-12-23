"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { founderName } from "@/lib/founders";
import { formatCents } from "@/lib/settleUp";
import { record } from "@/server/activity";
import { isFounder, requireFounder } from "@/server/auth/session";
import { settleDesigner, undoDesignerPayment } from "@/server/designers/pay";
import { addDesigner, designerById, setDesignerActive } from "@/server/designers/people";
import { releaseUnfinished } from "@/server/designers/work";

export type FormState = {
  problems: string[];
  done?: string;
  /** What was typed into an add that was refused. */
  values?: { name: string; email: string };
};

function refresh() {
  revalidatePath("/admin", "layout");
  revalidatePath("/designer", "layout");
}

const NewDesigner = z.object({
  name: z.string().trim().min(1, "Add the designer's name.").max(80, "Keep the name under 80 characters."),
  email: z.email("Use the email address of the Google account they sign in with."),
});

/** Adds a designer. They can sign in with Google using that email from then on. */
export async function addDesignerAction(_previous: FormState, form: FormData): Promise<FormState> {
  const founder = await requireFounder();
  const values = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  const refused = (...problems: string[]) => ({ problems, values });
  const parsed = NewDesigner.safeParse({ name: values.name, email: values.email.trim().toLowerCase() });
  if (!parsed.success) return refused(...parsed.error.issues.map((issue) => issue.message));
  if (isFounder(parsed.data.email)) return refused("That's a founder's email. A founder signs in as a founder.");
  if ((await addDesigner(parsed.data.name, parsed.data.email, founder.email)) === "exists") return refused(`${parsed.data.email} is already a designer.`);
  await record(founder.email, "added a designer", { detail: `${parsed.data.name}, ${parsed.data.email}` });
  refresh();
  return { problems: [], done: `${parsed.data.name} can sign in now.` };
}

/**
 * Deactivates a designer, which signs them out and gives their unfinished designs back to the pool, or lets one back
 * in. Designs they finished stay theirs, so a business that signs up later still earns them their share.
 */
export async function setDesignerActiveAction(form: FormData) {
  const founder = await requireFounder();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const active = form.get("active") === "true";
  const designer = await setDesignerActive(id.data, active, founder.email);
  if (!designer) return refresh();
  const released = active ? 0 : await releaseUnfinished(designer.id);
  const returned = released ? `, ${released} unfinished ${released === 1 ? "design" : "designs"} back to the pool` : "";
  await record(founder.email, active ? "let a designer back in" : "deactivated a designer", { detail: `${designer.name}, ${designer.email}${returned}` });
  refresh();
}

const Settle = z.object({ id: z.uuid(), cents: z.coerce.number().int().positive() });

/** Records that a founder sent a designer everything they are owed by Zelle, today. A stale amount records nothing. */
export async function settleDesignerAction(form: FormData) {
  const founder = await requireFounder();
  const parsed = Settle.safeParse(Object.fromEntries(form));
  const designer = parsed.success ? await designerById(parsed.data.id) : null;
  if (!parsed.success || !designer) return;
  const payment = await settleDesigner(designer.id, parsed.data.cents, founder.email);
  if (payment) await record(founder.email, "paid a designer", { detail: `${formatCents(payment.amountCents)} to ${designer.name} by Zelle` });
  refresh();
}

/** Takes back a payment that was marked by mistake, so the designer is owed it again. */
export async function undoDesignerPaymentAction(form: FormData) {
  const founder = await requireFounder();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return;
  const removed = await undoDesignerPayment(id.data);
  const designer = removed ? await designerById(removed.designerId) : null;
  if (removed) await record(founder.email, "undid a Zelle mark", { detail: `${formatCents(removed.amountCents)} to ${designer?.name ?? "a designer"}, first recorded by ${founderName(removed.recordedBy)}` });
  refresh();
}
