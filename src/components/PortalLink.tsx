"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { PORTAL_HREF, PORTAL_LINK_LABEL, PORTAL_SIGNED_IN_HINT } from "@/content/siteLinks";

const ignoreChanges = () => () => {};
const readHint = () => document.cookie.split("; ").some((pair) => pair.startsWith(`${PORTAL_SIGNED_IN_HINT}=`));
const prerendered = () => false;

/** "Sign in" for visitors and "Portal" for owners who are signed in, on pages that are prerendered for everyone. */
export default function PortalLink({ className }: { className: string }) {
  const signedIn = useSyncExternalStore(ignoreChanges, readHint, prerendered);
  return (
    <Link href={PORTAL_HREF} className={className}>
      {signedIn ? PORTAL_LINK_LABEL.signedIn : PORTAL_LINK_LABEL.signedOut}
    </Link>
  );
}
