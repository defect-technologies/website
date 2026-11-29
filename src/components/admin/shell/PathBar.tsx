import { CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr";
import { Fragment } from "react";
import AdminLink, { LinkArrow } from "./AdminLink";

export type Crumb = { label: string; href: string };
export type PagerLinks = { at: number; of: number; previous: string | null; next: string | null };

const ROUND = "focus-visible:outline-ink grid size-10 shrink-0 place-items-center rounded-control focus-visible:outline-2";

function Step({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) {
    return (
      <span aria-disabled="true" className={`${ROUND} text-ink/25`}>
        {children}
        <span className="sr-only">{label}, none</span>
      </span>
    );
  }
  return (
    <AdminLink href={href} scroll={false} aria-label={label} className={`${ROUND} bg-paper-shade text-ink hover:bg-paper-shade/70`}>
      <LinkArrow>{children}</LinkArrow>
    </AdminLink>
  );
}

/** Where a row sits in its list, with the way to the one before and the one after. */
export function Pager({ pager, noun }: { pager: PagerLinks; noun: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span className="text-ink-soft px-1 text-sm tabular-nums">
        {pager.at} of {pager.of}
      </span>
      <Step href={pager.previous} label={`Previous ${noun}`}>
        <CaretLeft size={18} weight="bold" aria-hidden="true" />
      </Step>
      <Step href={pager.next} label={`Next ${noun}`}>
        <CaretRight size={18} weight="bold" aria-hidden="true" />
      </Step>
    </span>
  );
}

/**
 * The way back on a page below a tab: a Back button to the page above, and the path with each name a link. A laptop
 * shows the pages above as columns, so the bar is for the phone unless `always` is set.
 */
export default function PathBar({ crumbs, pager, noun = "business", always = false }: { crumbs: Crumb[]; pager?: PagerLinks | null; noun?: string; always?: boolean }) {
  const back = crumbs[crumbs.length - 1];
  return (
    <nav aria-label="Path" className={`flex items-center gap-2 ${always ? "" : "lg:hidden"}`}>
      <AdminLink href={back.href} aria-label={`Back to ${back.label}`} className={`${ROUND} bg-paper-shade text-ink hover:bg-paper-shade/70`}>
        <LinkArrow>
          <CaretLeft size={18} weight="bold" aria-hidden="true" />
        </LinkArrow>
      </AdminLink>
      <ol className="flex min-w-0 flex-1 items-center gap-1 text-sm">
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.href}>
            {index > 0 && <CaretRight size={12} className="text-ink-faint shrink-0" aria-hidden="true" />}
            <li className="min-w-0">
              <AdminLink href={crumb.href} className="text-ink-soft hover:text-ink focus-visible:outline-ink block truncate rounded px-1 py-2 font-medium focus-visible:outline-2">
                {crumb.label}
              </AdminLink>
            </li>
          </Fragment>
        ))}
      </ol>
      {pager && pager.of > 1 && <Pager pager={pager} noun={noun} />}
    </nav>
  );
}
