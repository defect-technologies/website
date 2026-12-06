import Link from "next/link";
import { ButtonLink } from "./Button";
import { CLIENT_SIGN_IN } from "@/content/siteLinks";

/** On "start" the visitor is already requesting a website, and on "welcome" we've already built theirs, so neither offers it. */
type Page = "home" | "team" | "start" | "welcome" | "other";

const LINK = "text-ink rounded-md px-2 py-1 text-base font-medium hover:bg-paper-shade focus-visible:outline-2 focus-visible:outline-ink";

/** A phone has room for the wordmark and one more control. The footer repeats every link these hide. */
const WIDE_ONLY = "hidden sm:inline-flex";

const offersRequest = (page: Page) => page !== "start" && page !== "welcome";

/** On the home page the painted wordmark is the title, so the small one only appears elsewhere. */
export default function SiteNav({ page }: { page: Page }) {
  const home = page === "home";
  const signInVisibility = offersRequest(page) ? WIDE_ONLY : "inline-flex";
  return (
    <nav className="bg-paper/85 fixed inset-x-0 top-0 z-40 flex h-16 items-center justify-between gap-2 px-4 backdrop-blur-sm sm:px-8">
      {home ? (
        <span />
      ) : (
        <Link href="/" className="font-script text-ink shrink-0 rounded-md px-2 text-3xl leading-[1.4] focus-visible:outline-2 focus-visible:outline-ink">
          defect.tech
        </Link>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <Link href={home ? "/team" : "/"} className={`${LINK} ${WIDE_ONLY}`}>
          {home ? "Team" : "Home"}
        </Link>
        <Link href={CLIENT_SIGN_IN.href} className={`${LINK} ${signInVisibility}`}>
          {CLIENT_SIGN_IN.label}
        </Link>
        {offersRequest(page) && (
          <ButtonLink href="/start" size="sm">
            Request a website
          </ButtonLink>
        )}
      </div>
    </nav>
  );
}
