import "server-only";
import { EVENTS_PATH } from "@/lib/measuredVisit";
import { env } from "../env";
import type { ClientSiteRow } from "./clientSites";

/** What a client site's editor needs to record its owner. */
export type EditorRecording = { token: string; host: string };

/** Null for anyone but the site's own owner. */
export function editorRecording(site: Pick<ClientSiteRow, "ownerEmail">, email: string): EditorRecording | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? "";
  if (!token || site.ownerEmail !== email.toLowerCase()) return null;
  return { token, host: new URL(EVENTS_PATH, env.siteUrl()).href };
}
