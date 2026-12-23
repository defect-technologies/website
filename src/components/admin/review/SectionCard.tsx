"use client";

import { CaretLeft, CaretRight, Check } from "@phosphor-icons/react";
import type { CriticKind } from "@/lib/critics";
import type { ReviewNote } from "@/lib/review";
import { QUICK_NOTES, quickNoteOn } from "@/lib/reviewSections";
import type { SectionSteps } from "./useSectionSteps";
import { Button } from "../../Button";

type Props = { steps: SectionSteps; notes: ReviewNote[]; onQuickNote: (kind: CriticKind) => void; className?: string };

/**
 * One section of the preview at a time, while pointing: step to the one before or after, and add any of the six usual
 * notes to it with a tap. A note that is on shows a check and comes off with a second tap. Talking or typing adds a
 * note in the founder's own words to the same section.
 */
export default function SectionCard({ steps, notes, onQuickNote, className = "" }: Props) {
  const { current, at, sections } = steps;
  if (!current) return null;
  return (
    <section aria-label="Section of this preview" className={`flex flex-col gap-3 ${className}`}>
      <div className="flex items-center gap-2">
        <Button size="icon" onClick={steps.previous} disabled={at === 0}>
          <CaretLeft size={18} weight="bold" aria-hidden="true" />
          <span className="sr-only">Section before</span>
        </Button>
        <p aria-live="polite" className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-ink-soft shrink-0 text-sm tabular-nums">
            {at + 1} of {sections.length}
          </span>
          <span className="truncate text-base font-semibold">{steps.name}</span>
        </p>
        <Button size="icon" onClick={steps.next} disabled={at >= sections.length - 1}>
          <CaretRight size={18} weight="bold" aria-hidden="true" />
          <span className="sr-only">Section after</span>
        </Button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {QUICK_NOTES.map((quick) => {
          const on = Boolean(quickNoteOn(notes, current, quick.kind));
          return (
            <li key={quick.kind}>
              <Button variant="toggle" size="chip" aria-pressed={on} onClick={() => onQuickNote(quick.kind)}>
                {on && <Check size={14} weight="bold" aria-hidden="true" />}
                {quick.label}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
