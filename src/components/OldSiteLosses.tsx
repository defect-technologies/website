import { MinusCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

/** What the old website does that the new one doesn't, under the heading the page gives it. Nothing when the list is empty. */
export default function OldSiteLosses({ sentences, heading, note, className = "flex flex-col gap-3" }: { sentences: string[]; heading: ReactNode; note: string; className?: string }) {
  if (sentences.length === 0) return null;
  return (
    <section className={className}>
      {heading}
      <ul className="flex max-w-[60ch] flex-col gap-2">
        {sentences.map((sentence) => (
          <li key={sentence} className="flex items-start gap-2.5">
            <MinusCircle size="1.2em" weight="bold" className="text-ink-faint mt-1 shrink-0" aria-hidden="true" />
            <span className="min-w-0 text-pretty wrap-break-word">{sentence}</span>
          </li>
        ))}
      </ul>
      <p className="text-ink-soft text-pretty">{note}</p>
    </section>
  );
}
