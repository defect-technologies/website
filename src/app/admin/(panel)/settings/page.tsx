import { SignOut } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { FreshOnArrival } from "@/components/admin/overview/LiveRefresh";
import { pageFrom } from "@/components/admin/Pager";
import Activity from "@/components/admin/settings/Activity";
import Automation from "@/components/admin/settings/Automation";
import Connections from "@/components/admin/settings/Connections";
import Emails from "@/components/admin/settings/Emails";
import Money from "@/components/admin/settings/Money";
import SectionTabs from "@/components/admin/settings/SectionTabs";
import Team from "@/components/admin/settings/Team";
import PageTop from "@/components/admin/shell/PageTop";
import SubmitButton from "@/components/admin/SubmitButton";
import { SECTION_LABEL, SETTINGS_SECTIONS, type SettingsSection } from "@/lib/adminPaths";
import { requireFounder, type Founder } from "@/server/auth/session";
import { readStarted } from "@/server/requestCache";
import { founderSignOut } from "../sessionActions";

type Query = { s?: string; q?: string; p?: string; mailbox?: string };

const sectionIn = (value: string | undefined): SettingsSection => SETTINGS_SECTIONS.find((section) => section === value) ?? "automation";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Query> }): Promise<Metadata> {
  return { title: `${SECTION_LABEL[sectionIn((await searchParams).s)]}, Settings` };
}

function Section({ section, founder, query }: { section: SettingsSection; founder: Founder; query: Query }) {
  if (section === "emails") return <Emails />;
  if (section === "money") return <Money signedIn={founder.email} />;
  if (section === "team") return <Team signedIn={founder.email} />;
  if (section === "connections") return <Connections mailbox={query.mailbox} />;
  if (section === "activity") return <Activity query={(query.q ?? "").trim().slice(0, 100)} page={pageFrom(query.p)} />;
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
    <div className={`flex flex-col gap-6 ${section === "activity" ? "max-w-5xl" : "max-w-3xl"}`}>
      <PageTop title="Settings" settings={false}>
        <FreshOnArrival renderedAt={readStarted()} />
        <form action={founderSignOut} className="flex items-center gap-2">
          <span className="text-ink-faint max-w-40 min-w-0 truncate text-sm max-sm:hidden">{founder.name}</span>
          <SubmitButton variant="soft" size="sm" icon={<SignOut size={16} aria-hidden="true" />}>
            Sign out
          </SubmitButton>
        </form>
      </PageTop>
      <SectionTabs current={section} />
      <Section section={section} founder={founder} query={query} />
    </div>
  );
}
