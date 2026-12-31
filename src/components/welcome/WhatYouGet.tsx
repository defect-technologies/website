import type { Icon } from "@phosphor-icons/react";
import { Browser, ChartBar, EnvelopeSimple, HardDrives, PencilSimple } from "@phosphor-icons/react/dist/ssr";
import { CANCEL_ANYTIME, INCLUDED, whatYouGetHeading, type IncludedKind } from "@/content/welcome";
import SectionHeading from "./SectionHeading";

const ICONS: Record<IncludedKind, Icon> = {
  website: Browser,
  hosting: HardDrives,
  updates: EnvelopeSimple,
  editor: PencilSimple,
  report: ChartBar,
};

/** Everything the monthly price buys. On a wide screen the heading and the cancellation note stand beside the list. */
export default function WhatYouGet({ price, className }: { price: number; className: string }) {
  return (
    <section className={className} aria-labelledby="plan">
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-rows-[auto_1fr] lg:gap-y-8">
        <SectionHeading id="plan">{whatYouGetHeading(price)}</SectionHeading>
        <ul className="flex flex-col gap-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {INCLUDED.map(({ kind, title, detail }) => {
            const ItemIcon = ICONS[kind];
            return (
              <li key={kind} className="flex gap-5">
                <ItemIcon size={32} aria-hidden="true" className="text-ink shrink-0" />
                <div className="flex flex-col gap-1">
                  <h3 className="heading-section text-ink">{title}</h3>
                  <p className="text-ink-soft max-w-[50ch] text-lg text-pretty">{detail}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-ink-soft max-w-[40ch] text-lg text-pretty">{CANCEL_ANYTIME}</p>
      </div>
    </section>
  );
}
