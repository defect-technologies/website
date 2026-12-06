"use server";

import { eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { mailboxes } from "@/server/db/schema";
import { isStudioAddress } from "@/lib/coldSender";

/** Marks the inbox cold email goes out from. An inbox on defect.tech is refused: it's the studio's own. */
export async function makeSenderAction(mailboxId: string) {
  const founder = await requireFounder();
  const database = await db();
  const [chosen] = await database.select({ email: mailboxes.email }).from(mailboxes).where(eq(mailboxes.id, mailboxId));
  if (!chosen || isStudioAddress(chosen.email)) return;
  await database.update(mailboxes).set({ isSender: false }).where(ne(mailboxes.id, mailboxId));
  const [mailbox] = await database.update(mailboxes).set({ isSender: true }).where(eq(mailboxes.id, mailboxId)).returning();
  await record(founder.email, "changed sending inbox", { detail: mailbox?.email ?? "" });
  revalidatePath("/admin", "layout");
}

export async function disconnectMailboxAction(mailboxId: string) {
  const founder = await requireFounder();
  const [removed] = await (await db()).delete(mailboxes).where(eq(mailboxes.id, mailboxId)).returning();
  await record(founder.email, "disconnected inbox", { detail: removed?.email ?? "" });
  revalidatePath("/admin", "layout");
}
