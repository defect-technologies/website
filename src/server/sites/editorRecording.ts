import "server-only";
import { EVENTS_PATH } from "@/lib/measuredVisit";
import { env } from "../env";
import { recordingChoice } from "../portal/recordingChoice";
import type { ClientSiteRow } from "./clientSites";

/** What a client site's editor needs to record an owner who agreed. */
export type EditorRecording = { token: string; host: string };

/** Null unless the site's own owner agreed in their portal. Nobody else who can open the editor is ever recorded. */
export async function editorRecording(site: Pick<ClientSiteRow, "ownerEmail">, email: string): Promise<EditorRecording | null> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? "";
  if (!token || site.ownerEmail !== email.toLowerCase() || (await recordingChoice(email)) !== "agreed") return null;
  return { token, host: new URL(EVENTS_PATH, env.siteUrl()).href };
}
