"use client";

import { usePathname } from "next/navigation";
import WorkingDot from "../overview/WorkingDot";
import AdminLink, { PendingReport, usePendingChoice } from "./AdminLink";
import { TABS, tabOf, type TabCounts, type TabId } from "./tabs";

function Badge({ id, counts }: { id: TabId; counts: TabCounts }) {
  const count = id === "today" ? counts.today : id === "inbox" ? counts.inbox : 0;
  if (id === "pipeline" && counts.building) {
    return (
      <span className="absolute top-1.5 left-[calc(50%+0.75rem)]">
        <WorkingDot />
        <span className="sr-only"> building now</span>
      </span>
    );
  }
  if (!count) return null;
  return (
    <span className="bg-ink text-paper absolute top-1 left-[calc(50%+0.5rem)] min-w-5 rounded-full px-1 text-center text-xs font-semibold tabular-nums">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

/** The phone's tabs, at the bottom where a thumb reaches them. The bar stays on every page and marks the tab you are in. */
/** Pages that show one item at a time on the full screen, with their own Close button and their own bar at the bottom. */
const FULL_SCREEN = ["/admin/designs/", "/admin/review", "/admin/today/"];

export default function TabBar({ counts }: { counts: TabCounts }) {
  const pathname = usePathname();
  const [current, report] = usePendingChoice(tabOf(pathname));
  if (FULL_SCREEN.some((path) => pathname.startsWith(path))) return null;
  return (
    <nav aria-label="Admin" className="bg-paper/95 border-ink/10 fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-3">
        {TABS.map((tab) => {
          const selected = current === tab.id;
          const TabIcon = tab.icon;
          return (
            <li key={tab.id}>
              <AdminLink
                href={tab.href}
                aria-current={selected ? "page" : undefined}
                className={`focus-visible:outline-ink relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 ${selected ? "text-ink font-semibold" : "text-ink-soft"}`}
              >
                <TabIcon size={22} weight={selected ? "fill" : "regular"} aria-hidden="true" />
                {tab.label}
                {selected && <span aria-hidden="true" className="bg-vermilion absolute inset-x-6 top-0 h-0.5 rounded-full" />}
                <Badge id={tab.id} counts={counts} />
                <PendingReport choice={tab.id} report={report} />
              </AdminLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
