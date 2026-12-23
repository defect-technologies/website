/** The look of a row of choices where one is on. A plain module, so server and client components share the classes. */
export const SEGMENT_TRACK = "bg-paper-shade flex rounded-control p-1";

export const SEGMENT =
  "focus-visible:outline-ink items-center rounded-control-inset text-sm font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2";

export const segmentState = (on: boolean) => (on ? "bg-surface text-ink shadow-card" : "text-ink-soft hover:text-ink");

/** The same look for a radio's label, which knows by itself whether it is on. */
export const SEGMENT_RADIO = "text-ink-soft has-checked:bg-surface has-checked:text-ink has-checked:shadow-card has-focus-visible:outline-ink has-focus-visible:outline-2";
