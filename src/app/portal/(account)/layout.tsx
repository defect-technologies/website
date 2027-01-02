import type { ReactNode } from "react";
import RecordVisit from "@/components/portal/RecordVisit";
import { currentPortalUser } from "@/server/portal/session";
import { portalSitesFor } from "@/server/sites/clientSites";

/** Each page checks the sign-in itself. This only records an owner's visit. The editors they invite aren't recorded. */
export default async function SignedInLayout({ children }: { children: ReactNode }) {
  const user = await currentPortalUser();
  const sites = user ? await portalSitesFor(user.email) : [];
  return (
    <>
      {sites.some((site) => site.role === "owner") && <RecordVisit />}
      {children}
    </>
  );
}
