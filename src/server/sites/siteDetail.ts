import "server-only";
import { desc, eq } from "drizzle-orm";
import { founderNote, RUNNER_ACTOR } from "@/lib/previewJobs";
import { authorOf, describeChange, groupChanges } from "@/lib/siteChanges";
import { activityFor } from "../activity";
import { db } from "../db/client";
import { clientSites, previewJobs, type Business, type ClientSite } from "../db/schema";
import { recentSiteChanges } from "../integrations/siteChanges";
import { inspoFor } from "../boards/inspo";
import { brandFilesFor } from "../leads/brandFiles";
import { threadFor } from "../mail/threads";
import { buildFor, runnerStatus } from "../runner/status";
import { flagsOnce, spotChecksOnce } from "../requestCache";
import { editorsOf } from "./siteEditors";

export type HistoryKind = "in" | "out" | "build" | "change" | "note" | "event";
export type HistoryItem = { key: string; at: Date; kind: HistoryKind; text: string; who: string };

async function siteFor(business: Business): Promise<ClientSite | null> {
  const rows = await (await db()).select().from(clientSites).where(eq(clientSites.businessId, business.id));
  if (rows[0]) return rows[0];
  const [bySlug] = await (await db()).select().from(clientSites).where(eq(clientSites.slug, business.slug));
  return bySlug ?? null;
}

async function jobsFor(businessId: string) {
  return (await db()).select().from(previewJobs).where(eq(previewJobs.businessId, businessId)).orderBy(desc(previewJobs.createdAt)).limit(50);
}

/** Edits to the live site, in the words the Site changes tab uses. Empty when the sites database isn't connected. */
async function changesFor(slug: string, ownerEmails: string[]): Promise<HistoryItem[]> {
  const result = await recentSiteChanges();
  if (result.state !== "ok") return [];
  const owners = new Set(ownerEmails.map((email) => email.toLowerCase()).filter(Boolean));
  return groupChanges(result.data.filter((change) => change.site === slug)).map((group) => {
    const author = authorOf(group.actor, owners);
    return { key: `change-${group.id}`, at: group.at, kind: "change", text: describeChange({ ...group, author }), who: "" };
  });
}

const NOTE_ACTIONS = ["note", "handoff note"];

/** A note reads as its own words. Anything else reads as what was done, with its detail; the builder's own retry text is left out. */
function eventItem(entry: Awaited<ReturnType<typeof activityFor>>[number]): HistoryItem {
  const base = { key: `event-${entry.id}`, at: entry.at, who: entry.actor };
  if (NOTE_ACTIONS.includes(entry.action)) return { ...base, kind: "note", text: entry.detail };
  const detail = founderNote(entry.detail);
  return { ...base, kind: entry.actor === RUNNER_ACTOR ? "build" : "event", text: detail ? `${entry.action}: ${detail}` : entry.action };
}

/** Everything about one business for its site page: the conversation, its build now and before, open flags and its history. */
export async function siteDetail(business: Business) {
  const [activity, thread, jobs, brand, inspo, site, flags, spotChecks, builds] = await Promise.all([
    activityFor(business.id),
    threadFor(business.id),
    jobsFor(business.id),
    brandFilesFor(business.id),
    inspoFor(business.id),
    siteFor(business),
    flagsOnce(),
    spotChecksOnce(),
    runnerStatus(),
  ]);
  const editorEmails = site ? (await editorsOf(site.id)).map((editor) => editor.email) : [];
  const changes = site ? await changesFor(site.slug, [site.ownerEmail, business.ownerEmail, business.email, ...editorEmails]) : [];
  const emails: HistoryItem[] = thread.map((message) => ({
    key: `mail-${message.id}`,
    at: message.at,
    kind: message.direction === "in" ? "in" : "out",
    text: message.direction === "in" ? message.body.slice(0, 160) : message.subject,
    who: message.kind === "automatic" ? "Automatic message" : message.direction === "in" ? "Them" : message.sentBy,
  }));
  const events: HistoryItem[] = activity.filter((entry) => !entry.action.startsWith("sent") && entry.action !== "replied").map(eventItem);
  return {
    thread,
    jobs,
    brand,
    inspo,
    site,
    flags: flags.filter((row) => row.flag.businessId === business.id),
    spotChecks: spotChecks.filter((row) => row.check.businessId === business.id),
    build: buildFor(builds, business.id),
    now: builds.now,
    history: [...emails, ...events, ...changes].sort((a, b) => b.at.getTime() - a.at.getTime()),
  };
}

export type SiteDetail = Awaited<ReturnType<typeof siteDetail>>;
