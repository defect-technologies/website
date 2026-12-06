import Link from "next/link";
import { CLIENT_SIGN_IN } from "@/content/siteLinks";

const LINK = "text-ink-soft hover:text-ink inline-flex min-h-11 items-center rounded-md px-2 focus-visible:outline-2 focus-visible:outline-ink sm:min-h-0 sm:py-1";

const PAGES = [{ href: "/team", label: "Team" }, CLIENT_SIGN_IN, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];

export default function SiteFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-10 sm:px-8">
      <p className="text-ink-soft px-2">Defect Technologies</p>
      <ul className="flex flex-wrap gap-x-2 gap-y-1">
        {PAGES.map((page) => (
          <li key={page.href}>
            <Link href={page.href} className={LINK}>
              {page.label}
            </Link>
          </li>
        ))}
        <li>
          <a href="mailto:hello@defect.tech" className={LINK}>
            hello@defect.tech
          </a>
        </li>
      </ul>
    </footer>
  );
}
