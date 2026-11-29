"use client";

import { CircleNotch } from "@phosphor-icons/react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ComponentProps, type PointerEvent, type ReactNode } from "react";

/**
 * A link to an admin page. The page is fetched when a pointer, a finger or the keyboard gets to the link, so most
 * clicks show it with no wait. `load={false}` is for a page that records that it was opened.
 *
 * The link is wanted only on the page where it was reached and only while the pointer or the focus is on it. A link
 * that stayed wanted would be fetched again after each refresh of the page it is on.
 */
export default function AdminLink({ load = true, ...rest }: ComponentProps<typeof Link> & { load?: boolean }) {
  const here = `${usePathname()}?${useSearchParams()}`;
  const [wantedOn, setWantedOn] = useState<string | null>(null);
  const want = () => setWantedOn(here);
  const forget = () => setWantedOn(null);
  // A finger leaves the link as it lifts, a moment before the click: only a mouse that moves away gives the link up.
  const leave = (event: PointerEvent) => {
    if (event.pointerType === "mouse") forget();
  };
  return <Link {...rest} prefetch={load && wantedOn === here} onPointerEnter={want} onPointerLeave={leave} onFocus={want} onBlur={forget} />;
}

/** A wait shorter than this shows no mark: a mark that comes and goes at once reads as a flicker. */
const AFTER_A_MOMENT = "transition-opacity delay-100 duration-150 motion-reduce:transition-none";

/** Inside a link, around its arrow: the arrow turns into a spinner while the page it opens is on the way. */
export function LinkArrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`relative grid shrink-0 place-items-center ${className}`}>
      <span className={`grid place-items-center ${AFTER_A_MOMENT} ${pending ? "opacity-0" : ""}`}>{children}</span>
      <CircleNotch size={16} weight="bold" aria-hidden="true" className={`absolute ${AFTER_A_MOMENT} ${pending ? "animate-spin opacity-100 motion-reduce:animate-none" : "opacity-0"}`} />
    </span>
  );
}

/** Inside a link that is `relative isolate`: its selected look, shown while the page it opens is on the way. */
export function PendingFill({ className }: { className: string }) {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className={`absolute inset-0 -z-10 rounded-[inherit] ${AFTER_A_MOMENT} ${pending ? "opacity-100" : "opacity-0"} ${className}`} />;
}

type Report<Choice> = (choice: Choice, pending: boolean) => void;

/**
 * For a set of links where one is marked as the current one. The mark moves at the click, before the page comes:
 * the first value is the choice to mark, and each link holds a `PendingReport` with the second.
 */
export function usePendingChoice<Choice>(current: Choice): [Choice, Report<Choice>] {
  const [clicked, setClicked] = useState<{ choice: Choice } | null>(null);
  const report = useCallback<Report<Choice>>((choice, pending) => {
    setClicked((held) => {
      if (pending) return { choice };
      return held?.choice === choice ? null : held;
    });
  }, []);
  return [clicked ? clicked.choice : current, report];
}

export function PendingReport<Choice>({ choice, report }: { choice: Choice; report: Report<Choice> }) {
  const { pending } = useLinkStatus();
  useEffect(() => report(choice, pending), [choice, pending, report]);
  return null;
}
