import "server-only";
import { planHasEnded } from "@/lib/cancellation";
import { isFounder } from "../auth/session";
import type { ClientSiteRow } from "./clientSites";
import { canEditSite } from "./siteEditors";

/** Who may edit a client site right now. Only defect.tech signs a `bot:` subject. Once a plan ends, only we may. */
export async function mayEdit(site: ClientSiteRow, subject: string): Promise<boolean> {
  if (subject.startsWith("bot:") || isFounder(subject)) return true;
  return !planHasEnded(site) && canEditSite(site, subject);
}
