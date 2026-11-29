"use client";

import { SETTINGS_SECTIONS, settingsPath, type SettingsSection } from "@/lib/adminPaths";
import AdminLink, { PendingReport, usePendingChoice } from "../shell/AdminLink";

export const SECTION_LABEL: Record<SettingsSection, string> = { automation: "Automation", emails: "Emails", money: "Money", team: "Team", connections: "Connections", activity: "Activity" };

/** The six sections as a row of tabs. Each is a link, so a section has its own address and the Back button works. */
export default function SectionTabs({ current }: { current: SettingsSection }) {
  const [marked, clicked] = usePendingChoice(current);
  return (
    <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="bg-paper-shade flex w-max rounded-control p-1">
        {SETTINGS_SECTIONS.map((section) => {
          const on = section === marked;
          return (
            <li key={section}>
              <AdminLink
                href={settingsPath(section)}
                aria-current={on ? "page" : undefined}
                className={`focus-visible:outline-ink inline-flex min-h-10 items-center rounded-control-inset px-3 text-sm font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2 ${on ? "bg-surface text-ink shadow-card" : "text-ink-soft hover:text-ink"}`}
              >
                {SECTION_LABEL[section]}
                <PendingReport choice={section} report={clicked} />
              </AdminLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
