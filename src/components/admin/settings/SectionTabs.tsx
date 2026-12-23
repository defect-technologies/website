"use client";

import { SECTION_LABEL, SETTINGS_SECTIONS, settingsPath, type SettingsSection } from "@/lib/adminPaths";
import AdminLink, { PendingReport, usePendingChoice } from "../shell/AdminLink";
import { SEGMENT, SEGMENT_TRACK, segmentState } from "../segment";

/** The six sections as a row of tabs. Each is a link, so a section has its own address and the Back button works. */
export default function SectionTabs({ current }: { current: SettingsSection }) {
  const [marked, clicked] = usePendingChoice(current);
  return (
    <nav aria-label="Settings sections" >
      <ul className={`${SEGMENT_TRACK} w-full flex-wrap max-sm:rounded-3xl sm:w-max sm:flex-nowrap`}>
        {SETTINGS_SECTIONS.map((section) => {
          const on = section === marked;
          return (
            <li key={section}>
              <AdminLink
                href={settingsPath(section)}
                aria-current={on ? "page" : undefined}
                className={`${SEGMENT} inline-flex min-h-10 px-3 ${segmentState(on)}`}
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
