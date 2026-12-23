import "server-only";
import { isFounder } from "../auth/session";
import type { ClientSiteRow } from "./clientSites";
import { canEditSite } from "./siteEditors";

/** Who may edit a client site right now. Only defect.tech signs a `bot:` subject. */
export async function mayEdit(site: ClientSiteRow, subject: string): Promise<boolean> {
  if (subject.startsWith("bot:") || isFounder(subject)) return true;
  return canEditSite(site, subject);
}
