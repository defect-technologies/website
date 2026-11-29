"use client";

import { GearSix } from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { NavLink, type NavItem } from "../NavLink";
import SearchBox from "../SearchBox";
import { PendingReport, usePendingChoice } from "./AdminLink";
import { SETTINGS_HREF, TABS, tabOf, type TabCounts, type TabId } from "./tabs";

const extras = (id: TabId, counts: TabCounts): Partial<NavItem> => ({ today: { count: counts.today }, pipeline: { live: counts.building }, inbox: { count: counts.inbox }, settings: {} })[id];

/** The laptop's navigator: search, the three tabs, and Settings at the bottom. It stays on every page and marks the tab you are in. */
export default function Sidebar({ counts }: { counts: TabCounts }) {
  const [current, report] = usePendingChoice(tabOf(usePathname()));
  return (
    <nav aria-label="Admin" className="flex min-h-0 flex-1 flex-col gap-3">
      <SearchBox />
      <ul className="flex flex-col">
        {TABS.map((tab, index) => (
          <li key={tab.id}>
            <NavLink item={{ ...tab, ...extras(tab.id, counts) }} current={current === tab.id} index={index} load>
              <PendingReport choice={tab.id} report={report} />
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="mt-auto">
        <NavLink item={{ href: SETTINGS_HREF, label: "Settings", icon: GearSix }} current={current === "settings"} index={3} load>
          <PendingReport<TabId> choice="settings" report={report} />
        </NavLink>
      </div>
    </nav>
  );
}
