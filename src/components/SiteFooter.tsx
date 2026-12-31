import Link from "next/link";
import { LEGAL_NAME, MAILING_ADDRESS } from "@/lib/seo";
import PortalLink from "./PortalLink";

const LINK = "text-ink-soft hover:text-ink inline-flex min-h-11 items-center rounded-control px-2 focus-visible:outline-2 focus-visible:outline-ink sm:min-h-0 sm:py-1";

const BEFORE_PORTAL = [{ href: "/team", label: "Team" }];
const AFTER_PORTAL = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
];

function pageItem(page: { href: string; label: string }) {
  return (
    <li key={page.href}>
      <Link href={page.href} className={LINK}>
        {page.label}
      </Link>
    </li>
  );
}

/** California (BPC 17538(d)) wants the seller's legal name and address on a page that sells, no smaller or harder to read than the offer. */
function SellerAddress() {
  return (
    <p className="text-ink-soft px-2 text-xl">
      <span className="block">{LEGAL_NAME}</span>
      <span className="block">{MAILING_ADDRESS}</span>
    </p>
  );
}

/** withAddress: for a page that takes payment. */
export default function SiteFooter({ withAddress = false }: { withAddress?: boolean }) {
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-10 sm:px-8">
      {withAddress ? <SellerAddress /> : <p className="text-ink-soft px-2">{LEGAL_NAME}, California</p>}
      <ul className="flex flex-wrap gap-x-2 gap-y-1">
        {BEFORE_PORTAL.map(pageItem)}
        <li>
          <PortalLink className={LINK} />
        </li>
        {AFTER_PORTAL.map(pageItem)}
        <li>
          <a href="mailto:hello@defect.tech" className={LINK}>
            hello@defect.tech
          </a>
        </li>
      </ul>
    </footer>
  );
}
