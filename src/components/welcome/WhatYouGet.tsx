import { CANCEL_ANYTIME, INCLUDED, whatYouGetHeading, type IncludedKind } from "@/content/welcome";
import PaintedScene from "./PaintedScene";
import SectionHeading from "./SectionHeading";

/** The outer columns are as wide as the narrow pictures, and a wide picture also takes the middle one. That keeps every row's pictures the same height. */
const COLUMNS = "md:grid-cols-[minmax(0,1fr)_minmax(0,0.2926fr)_minmax(0,1fr)]";

const PLACES: Record<IncludedKind, string> = {
  website: "md:col-span-3 lg:col-span-2",
  hosting: "",
  updates: "md:col-span-2",
  editor: "md:col-span-2",
  report: "",
};

/** Everything the monthly price buys, each as a painted scene. On a wide screen the heading and the cancellation note stand beside the first. */
export default function WhatYouGet({ price, className }: { price: number; className: string }) {
  return (
    <section className={className} aria-labelledby="plan">
      <div className={`grid gap-x-12 gap-y-12 lg:gap-y-16 ${COLUMNS}`}>
        <div className="flex flex-col gap-8 md:col-span-3 lg:col-span-1 lg:pt-6">
          <SectionHeading id="plan">{whatYouGetHeading(price)}</SectionHeading>
          <p className="text-ink-soft max-w-[40ch] text-lg text-pretty">{CANCEL_ANYTIME}</p>
        </div>
        <ul role="list" className="contents">
          {INCLUDED.map(({ kind, title, detail }) => (
            <li key={kind} className={`flex flex-col gap-4 ${PLACES[kind]}`}>
              <PaintedScene kind={kind} />
              <div className="flex flex-col gap-1">
                <h3 className="heading-card text-ink">{title}</h3>
                <p className="text-ink-soft max-w-[50ch] text-lg text-pretty">{detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
