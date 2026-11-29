import { SignOut } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import Activity from "@/components/admin/settings/Activity";
import Automation from "@/components/admin/settings/Automation";
import Connections from "@/components/admin/settings/Connections";
import Emails from "@/components/admin/settings/Emails";
import Money from "@/components/admin/settings/Money";
import Team from "@/components/admin/settings/Team";
import PageTop from "@/components/admin/shell/PageTop";
import SubmitButton from "@/components/admin/SubmitButton";
import { SETTINGS_SECTIONS, settingsPath, type SettingsSection } from "@/lib/adminPaths";
import { requireFounder, type Founder } from "@/server/auth/session";
import { founderSignOut } from "../sessionActions";

type Query = { s?: string; q?: string; mailbox?: string };

const LABEL: Record<SettingsSection, string> = { automation: "Automation", emails: "Emails", money: "Money", team: "Team", connections: "Connections", activity: "Activity" };

const sectionIn = (value: string | undefined): SettingsSection => SETTINGS_SECTIONS.find((section) => section === value) ?? "automation";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Query> }): Promise<Metadata> {
  return { title: `${LABEL[sectionIn((await searchParams).s)]}, Settings` };
}

/** The six sections as a row of tabs. Each is a link, so a section has its own address and the Back button works. */
function Sections({ current }: { current: SettingsSection }) {
  return (
    <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="bg-paper-shade flex w-max rounded-control p-1">
        {SETTINGS_SECTIONS.map((section) => {
          const on = section === current;
          return (
            <li key={section}>
              <Link
                href={settingsPath(section)}
                aria-current={on ? "page" : undefined}
                className={`focus-visible:outline-ink inline-flex min-h-10 items-center rounded-control-inset px-3 text-sm font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2 ${on ? "bg-surface text-ink shadow-card" : "text-ink-soft hover:text-ink"}`}
              >
                {LABEL[section]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Section({ section, founder, query }: { section: SettingsSection; founder: Founder; query: Query }) {
  if (section === "emails") return <Emails />;
  if (section === "money") return <Money signedIn={founder.email} />;
  if (section === "team") return <Team signedIn={founder.email} />;
  if (section === "connections") return <Connections mailbox={query.mailbox} />;
  if (section === "activity") return <Activity query={(query.q ?? "").trim().slice(0, 100)} />;
  return <Automation />;
}

/**
 * Everything a founder sets, on one page with six sections. Each value is changed where it shows: no section has a
 * page below it, and what does not fit opens in place.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const founder = await requireFounder();
  const query = await searchParams;
  const section = sectionIn(query.s);
  return (
    <>
      <PageTop title="Settings" settings={false}>
        <form action={founderSignOut} className="flex items-center gap-2">
          <span className="text-ink-faint max-w-40 min-w-0 truncate text-sm max-sm:hidden">{founder.name}</span>
          <SubmitButton variant="soft" size="sm" icon={<SignOut size={16} aria-hidden="true" />}>
            Sign out
          </SubmitButton>
        </form>
      </PageTop>
      <Sections current={section} />
      <div className={section === "activity" ? "" : "max-w-3xl"}>
        <Section section={section} founder={founder} query={query} />
      </div>
    </>
  );
}
