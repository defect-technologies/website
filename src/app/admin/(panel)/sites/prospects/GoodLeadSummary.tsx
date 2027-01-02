import AdminLink from "@/components/admin/shell/AdminLink";
import { Card, InfoTip } from "@/components/admin/ui";
import type { GoodLeadCounts } from "@/server/prospects";

const number = new Intl.NumberFormat("en-US");

const SIZE = { main: "text-6xl", part: "text-3xl" };

type CountProps = { label: string; count: number; query: string; shown: string; size?: keyof typeof SIZE; faint?: boolean };

/** One number, linked to the list it counts. `query` is that list's filters, and `shown` the filters on the page now. */
function Count({ label, count, query, shown, size = "part", faint = false }: CountProps) {
  const current = query === shown;
  return (
    <AdminLink
      href={`/admin/sites/prospects${query && `?${query}`}`}
      scroll={false}
      aria-current={current ? "true" : undefined}
      className={`focus-visible:outline-ink flex flex-col gap-1 rounded-xl px-3 py-2 transition-colors duration-150 focus-visible:outline-2 ${current ? "bg-paper-shade" : "hover:bg-paper-shade"}`}
    >
      <span className={`font-display leading-none font-black tabular-nums ${SIZE[size]} ${faint ? "text-ink-soft" : ""}`}>{number.format(count)}</span>
      <span className="text-ink-soft text-sm">{label}</span>
    </AdminLink>
  );
}

/** How many good leads there are in the whole database, whatever the filters below show. */
export default function GoodLeadSummary({ counts, shown }: { counts: GoodLeadCounts; shown: string }) {
  return (
    <Card as="section" aria-label="Good leads" className="flex flex-wrap items-end gap-x-8 gap-y-2 p-3">
      <div className="flex items-end">
        <Count label="Good leads" count={counts.good} query="good=1" shown={shown} size="main" />
        <InfoTip className="mb-1.5">They have a name, a website and an email address, need a redesign, and haven&apos;t opted out.</InfoTip>
      </div>
      <div className="flex items-end gap-x-2">
        <Count label="In Pipeline" count={counts.inPipeline} query="good=1&lead=yes" shown={shown} />
        <Count label="Not in Pipeline yet" count={counts.notInPipeline} query="good=1&lead=no" shown={shown} />
      </div>
      <div className="sm:ms-auto">
        <Count label="All searched" count={counts.searched} query="" shown={shown} faint />
      </div>
    </Card>
  );
}
