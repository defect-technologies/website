"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { record } from "@/server/activity";
import { DESIGNER_HOME, endDesignerSession, requireDesigner, SIGN_IN_PATH } from "@/server/auth/designerSession";
import { type BoardDecisionKind, boardIdIn, decideBoard } from "@/server/boards/decide";
import { claimBoard, owns } from "@/server/designers/claims";

const refresh = () => revalidatePath("/designer", "layout");

/** What the To do page tells the designer after each decision: what happens now. */
const DONE = { choose: "building", redraw: "drawing" } as const satisfies Partial<Record<BoardDecisionKind, string>>;

/**
 * A decision on a waiting design. The first designer to decide on a business's designs makes it theirs, so a design
 * another designer already decided on is refused.
 */
async function decideOwn(kind: keyof typeof DONE, formData: FormData) {
  const designer = await requireDesigner();
  const { result, board } = await claimBoard(boardIdIn(formData), designer.id);
  if (!board || result === "taken") redirect(`${DESIGNER_HOME}?missed=taken`);
  if (result === "gone" && !(await owns(designer.id, board.businessId))) redirect(`${DESIGNER_HOME}?missed=gone`);
  if (result === "claimed") await record(designer.email, "took a design", { businessId: board.businessId });
  const { missed } = await decideBoard(kind, formData, designer.email);
  refresh();
  if (missed) redirect(`${DESIGNER_HOME}?missed=gone`);
  redirect(`${DESIGNER_HOME}?done=${DONE[kind]}`);
}

export async function chooseAsDesignerAction(formData: FormData) {
  await decideOwn("choose", formData);
}

/** New designs are drawn from the designer's notes, so asking without any is refused before the business becomes theirs. */
export async function redrawAsDesignerAction(formData: FormData) {
  await requireDesigner();
  if (!String(formData.get("feedback") ?? "").trim()) redirect(`${DESIGNER_HOME}?missed=notes`);
  await decideOwn("redraw", formData);
}

export async function designerSignOutAction() {
  await endDesignerSession();
  redirect(SIGN_IN_PATH);
}
