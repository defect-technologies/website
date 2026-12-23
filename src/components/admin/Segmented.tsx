"use client";

import type { Icon } from "@phosphor-icons/react";
import { SEGMENT, SEGMENT_TRACK, segmentState } from "./segment";

export type Segment<Value extends string> = { value: Value; label: string; icon?: Icon };

type Props<Value extends string> = { label: string; options: Segment<Value>[]; value: Value; onChange: (value: Value) => void };

/** A row of choices where exactly one is on: the width of a preview, which picture of a repair the stage shows, or which design is in view. */
export default function Segmented<Value extends string>({ label, options, value, onChange }: Props<Value>) {
  return (
    <div role="group" aria-label={label} className={`${SEGMENT_TRACK} w-fit`}>
      {options.map(({ value: option, label: name, icon: OptionIcon }) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`${SEGMENT} inline-flex min-h-9 gap-1.5 px-3 ${segmentState(value === option)}`}
        >
          {OptionIcon && <OptionIcon size={18} weight={value === option ? "fill" : "regular"} aria-hidden="true" />}
          {name}
        </button>
      ))}
    </div>
  );
}
