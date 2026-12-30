import type { ReactNode } from "react";
import type { Step } from "@/lib/ladder";
import { ladderRows } from "@/server/pipelineHealth";
import LiveRefresh from "../overview/LiveRefresh";
import PageTop from "../shell/PageTop";
import Ladder from "./Ladder";
import NowBuilding from "./NowBuilding";

/**
 * Pipeline's two columns. On a laptop the steps stay at the left and the selected step opens beside them, so with the
 * tab bar there are three columns and never more. On a phone one of the two shows: the steps, or the step that is open.
 */
export default async function PipelineColumns({ selected, period, readAt, children }: { selected: Step | null; period: string | null; readAt: number; children?: ReactNode }) {
  const { rows, closed } = await ladderRows(period === "30");
  const stepIsOpen = selected !== null;
  return (
    <>
      <div className={`flex flex-col gap-6 ${stepIsOpen ? "max-lg:hidden" : ""}`}>
        <PageTop title="Pipeline">
          <LiveRefresh renderedAt={readAt} silent />
        </PageTop>
        <NowBuilding />
      </div>
      <div className="grid gap-x-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className={stepIsOpen ? "max-lg:hidden" : ""}>
          <Ladder rows={rows} closed={closed} selected={selected} period={period} />
        </div>
        <div className={`max-w-2xl min-w-0 ${stepIsOpen ? "" : "max-lg:hidden"}`}>{children ?? <p className="text-ink-faint grid min-h-64 place-items-center text-center">Select a step. Its businesses open here.</p>}</div>
      </div>
    </>
  );
}
