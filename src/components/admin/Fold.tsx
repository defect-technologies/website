import { Minus, Plus } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

/**
 * Something that opens in place below its own line: a plus sign marks it, and a minus sign once it is open. Rendered
 * on the server, so opening it needs no request. The signs follow their own fold alone, so one fold can sit in another.
 */
export default function Fold({ title, children, open = false, className = "" }: { title: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details open={open} className={className}>
      <summary className="text-ink-soft hover:text-ink focus-visible:outline-ink flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-control py-1.5 text-base font-medium focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{title}</span>
        <Plus size={18} weight="bold" className="shrink-0 [details[open]>summary>&]:hidden" aria-hidden="true" />
        <Minus size={18} weight="bold" className="hidden shrink-0 [details[open]>summary>&]:block" aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-4 pt-2 pb-3">{children}</div>
    </details>
  );
}
