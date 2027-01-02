"use client";

import { CaretRight } from "@phosphor-icons/react";
import { pipelinePath } from "@/lib/adminPaths";
import { STEP_LABEL, type LadderStep, type Step } from "@/lib/ladder";
import type { LadderRow } from "@/server/pipelineHealth";
import WorkingDot from "../overview/WorkingDot";
import AdminLink, { LinkArrow, PendingReport, usePendingChoice } from "../shell/AdminLink";
import { SEGMENT, SEGMENT_TRACK, segmentState } from "../segment";

const NOTE_TONE = { bad: "text-bad", warn: "text-warn" };

/** The steps come in four runs: find, make, sell, keep. A wider gap starts each run. */
const STARTS_A_RUN: LadderStep[] = ["design", "send", "setting_up"];

/** Every row takes its columns from the list, so a long count widens the count column for all steps. */
const SHARED_COLUMNS = "col-span-3 grid grid-cols-subgrid";

const ROW = "focus-visible:outline-ink col-span-3 grid min-h-14 grid-cols-subgrid items-center rounded-xl px-2 transition-colors duration-150 focus-visible:outline-2";

type Clicked = (step: Step | null, pending: boolean) => void;

function StepRow({ step, count, phrase, phraseClass, selected, period, clicked, faint = false, working = false }: { step: Step; count: number; phrase: string; phraseClass: string; selected: boolean; period: string | null; clicked: Clicked; faint?: boolean; working?: boolean }) {
  return (
    <AdminLink href={pipelinePath(step, { period })} aria-current={selected ? "true" : undefined} className={`${ROW} ${selected ? "bg-surface shadow-card" : "hover:bg-paper-shade"}`}>
      <span className={`font-display text-right text-3xl leading-none font-black tabular-nums ${faint || count === 0 ? "text-ink-faint" : "text-ink"}`}>{count}</span>
      <span className="flex min-w-0 flex-col">
        <span className={`flex items-center gap-2.5 text-lg ${selected ? "font-semibold" : "font-medium"} ${faint ? "text-ink-soft" : ""}`}>
          <span className="truncate">{STEP_LABEL[step]}</span>
          {working && <WorkingDot />}
          {working && <span className="sr-only">, in progress</span>}
        </span>
        {phrase && <span className={`truncate text-sm ${phraseClass}`}>{phrase}</span>}
      </span>
      <LinkArrow className="text-ink-faint">
        <CaretRight size={16} weight="bold" aria-hidden="true" />
      </LinkArrow>
      <PendingReport choice={step} report={clicked} />
    </AdminLink>
  );
}

function Period({ period, selected }: { period: string | null; selected: Step | null }) {
  const options = [
    { value: null, label: "Now" },
    { value: "30", label: "30 days" },
  ];
  return (
    <div role="group" aria-label="What the counts show" className={`${SEGMENT_TRACK} w-fit`}>
      {options.map((option) => {
        const on = option.value === period;
        return (
          <AdminLink
            key={option.label}
            href={pipelinePath(selected, { period: option.value })}
            aria-current={on ? "true" : undefined}
            className={`${SEGMENT} inline-flex min-h-9 px-3 ${segmentState(on)}`}
          >
            {option.label}
          </AdminLink>
        );
      })}
    </div>
  );
}

/**
 * The nine steps with how many businesses are on each. A step shows a phrase only when it has a problem. The switch
 * changes the counts to what each step produced in the last 30 days.
 */
export default function Ladder({ rows, closed, selected, period }: { rows: LadderRow[]; closed: number; selected: Step | null; period: string | null }) {
  const [marked, clicked] = usePendingChoice(selected);
  return (
    <nav aria-label="Steps" className="flex flex-col gap-4">
      <Period period={period} selected={selected} />
      <ol className="-mx-2 grid grid-cols-[minmax(3.25rem,max-content)_minmax(0,1fr)_auto] gap-x-3">
        {rows.map(({ step, count, working, note, result }) => (
          <li key={step} className={`${SHARED_COLUMNS} ${STARTS_A_RUN.includes(step) ? "mt-3" : ""}`}>
            <StepRow
              step={step}
              count={result ? result.count : count}
              phrase={result ? result.label : (note?.text ?? "")}
              phraseClass={result ? "text-ink-soft" : `font-medium ${NOTE_TONE[note?.tone ?? "warn"]}`}
              selected={marked === step}
              period={period}
              clicked={clicked}
              working={working && !period}
            />
          </li>
        ))}
        {!period && (
          <li className={`${SHARED_COLUMNS} mt-3`}>
            <StepRow step="closed" count={closed} phrase="" phraseClass="" selected={marked === "closed"} period={period} clicked={clicked} faint />
          </li>
        )}
      </ol>
    </nav>
  );
}
