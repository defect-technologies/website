import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { BoardActions } from "@/components/admin/designs/boardActions";
import DesignScreen from "@/components/admin/designs/DesignScreen";
import type { PagerLinks } from "@/components/admin/shell/PathBar";
import { TURN_PATH } from "@/lib/turn";
import { requireFounder } from "@/server/auth/session";
import { boardById, boardsToChoose, type BoardWithLead } from "@/server/boards/store";
import { chooseBoardAction, redrawBoardsAction, reviseBoardAction } from "../actions";

export const metadata: Metadata = { title: "Choose a design" };

const FOUNDER_BOARD_ACTIONS: BoardActions = { choose: chooseBoardAction, revise: reviseBoardAction, redraw: redrawBoardsAction };

const designPath = (board: BoardWithLead | undefined) => (board ? `/admin/designs/${board.id}` : null);

/** Where these designs are among all that wait, one set for each business. Null for designs that are already decided. */
function pagerFor(waiting: BoardWithLead[], board: BoardWithLead): PagerLinks | null {
  const index = waiting.findIndex((other) => other.id === board.id);
  if (index < 0) return null;
  return { at: index + 1, of: waiting.length, previous: designPath(waiting[index - 1]), next: designPath(waiting[index + 1]) };
}

/** Three designs for one lead, before its site is built: compare them, choose one and say what should change. */
export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ missed?: string }> }) {
  await requireFounder();
  const board = await boardById((await params).id);
  if (!board) notFound();
  const waiting = await boardsToChoose();
  // A business is asked about its newest designs: an older set that still waits opens the newest one.
  const newest = waiting.find((other) => other.businessId === board.businessId);
  if (!board.chosenAt && newest && newest.id !== board.id) redirect(`/admin/designs/${newest.id}`);
  return <DesignScreen board={board} actions={FOUNDER_BOARD_ACTIONS} close={{ href: TURN_PATH, label: "Close" }} canSearch pager={pagerFor(waiting, board)} missed={Boolean((await searchParams).missed)} />;
}
