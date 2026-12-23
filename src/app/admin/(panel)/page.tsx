import { ArrowRight, CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { buttonClasses } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";
import KnifeStroke from "@/components/admin/KnifeStroke";
import LiveRefresh from "@/components/admin/overview/LiveRefresh";
import AdminLink, { LinkArrow } from "@/components/admin/shell/AdminLink";
import PageTop from "@/components/admin/shell/PageTop";
import { requireFounder } from "@/server/auth/session";
import { today, type TodayRow } from "@/server/today";
import { cardClasses } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Today" };

/** The work to take first, big enough to start from. The knife stroke marks it as the place to begin. */
function First({ row, machineWaits }: { row: TodayRow; machineWaits: boolean }) {
  const holdsTheMachine = machineWaits && row.lane === "designs";
  return (
    <AdminLink href={row.href} className={cardClasses("focus-visible:outline-ink group flex flex-col items-start gap-4 p-6 focus-visible:outline-2 focus-visible:outline-offset-2")}>
      <span className="flex flex-col gap-2">
        <span className="relative isolate w-fit">
          <KnifeStroke className="text-vermilion/25 absolute -inset-x-3 inset-y-1 -z-10 h-[calc(100%-0.5rem)] w-[calc(100%+1.5rem)]" />
          <span className="font-display text-5xl leading-none font-black">{row.label}</span>
        </span>
        <span className="text-ink-soft text-lg">
          {row.unit}.{holdsTheMachine && " The machine waits for this."}
        </span>
      </span>
      <span className={buttonClasses("solid")}>
        Start
        <LinkArrow>
          <ArrowRight size={18} aria-hidden="true" className="transition-transform duration-150 ease-knife group-hover:translate-x-0.5 motion-reduce:transition-none" />
        </LinkArrow>
      </span>
    </AdminLink>
  );
}

function Rest({ rows }: { rows: TodayRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="divide-ink/8 divide-y">
      {rows.map((row) => (
        <li key={row.lane}>
          <AdminLink href={row.href} className="hover:bg-paper-shade/60 focus-visible:outline-ink -mx-2 flex min-h-14 items-center gap-3 rounded-control px-2 focus-visible:outline-2">
            <span className="min-w-0 flex-1 truncate text-lg font-medium">{row.label}</span>
            <span className="text-ink-soft shrink-0 tabular-nums">{row.unit}</span>
            <LinkArrow className="text-ink-faint">
              <CaretRight size={16} weight="bold" aria-hidden="true" />
            </LinkArrow>
          </AdminLink>
        </li>
      ))}
    </ul>
  );
}

/** What needs a founder, as a short list: one row for each kind of work. A row opens its items one at a time. */
export default async function TodayPage() {
  await requireFounder();
  const { rows, machineWaits, built, buildCap, sent, sendLimit, readAt } = await today();
  const [first, ...rest] = rows;

  return (
    <>
      <PageTop title="Today">
        <LiveRefresh renderedAt={readAt} silent />
      </PageTop>
      <div className="flex max-w-2xl flex-col gap-6">
        {first ? <First row={first} machineWaits={machineWaits} /> : <EmptyState title="Nothing needs you" />}
        <Rest rows={rest} />
        <p className="text-ink-faint text-sm">
          Today the machine built {built} of {buildCap} sites and sent {sent} of {sendLimit} emails.
        </p>
      </div>
    </>
  );
}
