import { CaretRight, SignOut } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import PageTop from "@/components/admin/shell/PageTop";
import SubmitButton from "@/components/admin/SubmitButton";
import { requireFounder } from "@/server/auth/session";
import { founderSignOut } from "../sessionActions";

export const metadata: Metadata = { title: "Settings" };

const PLACES = [
  { href: "/admin/setup/outreach", label: "Outreach", about: "Search, emails and inboxes" },
  { href: "/admin/setup/bots", label: "Bots", about: "The runner, the critics and the bot keys" },
  { href: "/admin/setup/designers", label: "Designers", about: "Founders, designers and taste" },
  { href: "/admin/setup/spot-checks", label: "Spot checks", about: "The share of sites that you rate" },
  { href: "/admin/money", label: "Money", about: "Expenses and what each founder owes" },
  { href: "/admin/builds", label: "Builds", about: "Every build that finished" },
  { href: "/admin/sites", label: "Old business list", about: "Previews, site changes, prospects and the lead import" },
  { href: "/admin/setup/activity", label: "Activity", about: "Everything that anyone did" },
  { href: "/admin/designs", label: "Chosen designs", about: "Every design that a founder or a designer chose" },
];

/** Where the settings pages are until Settings becomes one page. */
export default async function SettingsPage() {
  const founder = await requireFounder();
  return (
    <>
      <PageTop title="Settings" settings={false} />
      <ul className="divide-ink/8 max-w-xl divide-y">
        {PLACES.map((place) => (
          <li key={place.href}>
            <Link href={place.href} className="hover:bg-paper-shade/60 focus-visible:outline-ink -mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-2 focus-visible:outline-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{place.label}</span>
                <span className="text-ink-faint truncate text-sm">{place.about}</span>
              </span>
              <CaretRight size={16} weight="bold" className="text-ink-faint shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <form action={founderSignOut} className="flex items-center gap-3">
        <SubmitButton variant="soft" size="sm" icon={<SignOut size={16} aria-hidden="true" />}>
          Sign out
        </SubmitButton>
        <span className="text-ink-faint min-w-0 truncate text-sm">{founder.name}</span>
      </form>
    </>
  );
}
