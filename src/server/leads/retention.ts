/** Removing previews: by a founder's press, and by the daily job as the privacy page promises. */
import "server-only";
import { and, asc, eq, ne, not, or, sql } from "drizzle-orm";
import { PREVIEW_ALIAS_DOMAIN } from "@/lib/previewHosts";
import { UNUSED_PREVIEW_DAYS } from "@/lib/previewJobs";
import { record } from "../activity";
import { closeFlagsOn } from "../bots/flags";
import { db } from "../db/client";
import { businesses, previewJobs, type Business } from "../db/schema";
import { env } from "../env";
import { deletePreviewDeployments } from "../integrations/vercel";
import { updateBusiness } from "./businesses";
import { cancelQueuedBuilds, isTurnedAway, turnedAway } from "./turnedAway";

/**
 * A business that pays, paid once, or has a site of its own, such as a favour site added by hand. Neither the daily job
 * nor a founder's button removes anything of theirs. A test business is never a client, not even once it is launched.
 */
const isClient = sql`(businesses.source <> 'test' and (businesses.paid_at is not null or businesses.vercel_project_id <> '' or businesses.launched_at is not null
  or businesses.stage in ('paid', 'live') or exists (select 1 from client_sites where client_sites.business_id = businesses.id)))`;

export async function isClientLead(businessId: string): Promise<boolean> {
  const [row] = await (await db()).select({ id: businesses.id }).from(businesses).where(and(eq(businesses.id, businessId), isClient));
  return Boolean(row);
}

/** Every address a preview of this lead was ever at. */
export async function previewAddresses(lead: Pick<Business, "id" | "previewUrl">): Promise<string[]> {
  const built = await (await db())
    .selectDistinct({ url: previewJobs.previewUrl })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, lead.id), ne(previewJobs.previewUrl, "")));
  return [...new Set([lead.previewUrl, ...built.map((job) => job.url)].filter(Boolean))];
}

export type Removal = { ok: true } | { ok: false; error: string };

type Deletion = Awaited<ReturnType<typeof deletePreviewDeployments>>;

function whyNotDeleted(deletion: Exclude<Deletion, { state: "ok" }>): string {
  if (deletion.state === "not_configured") return `Nothing was deleted. These settings are missing on this server: ${deletion.needs.join(", ")}.`;
  return `Nothing was deleted, because Vercel refused: ${deletion.message}`;
}

/**
 * The row loses its link only once Vercel has deleted the previews. previewRequestedAt stays set, which keeps the
 * runner from building the lead again by itself.
 */
async function markRemoved(lead: Business, actor: string, why: string) {
  const now = new Date();
  const stage = lead.stage === "preview_built" ? { stage: "new" as const } : {};
  await updateBusiness(lead.id, { previewUrl: "", previewBuiltAt: null, previewGoneAt: now, previewRequestedAt: lead.previewRequestedAt ?? now, ...stage });
  await closeFlagsOn(lead.id, ["preview-review", "build"], "Closed itself: the preview was deleted.", actor);
  await record(actor, "deleted the preview", { businessId: lead.id, detail: why });
}

export async function removePreview(lead: Business, actor: string, why: string): Promise<Removal> {
  if (await isClientLead(lead.id)) return { ok: false, error: "They're a client, so their preview stays." };
  const deletion = await deletePreviewDeployments(lead.slug, await previewAddresses(lead));
  if (deletion.state !== "ok") return { ok: false, error: whyNotDeleted(deletion) };
  await markRemoved(lead, actor, why);
  return { ok: true };
}

const noActiveJob = sql`not exists (select 1 from preview_jobs where preview_jobs.business_id = businesses.id and preview_jobs.status in ('queued', 'claimed', 'running'))`;

const builtThisLink = sql`preview_jobs where preview_jobs.business_id = businesses.id and preview_jobs.status = 'done' and preview_jobs.preview_url = businesses.preview_url`;

const OUR_PREVIEW_HOSTS = `^https://[^/]+\\.(vercel\\.app|${PREVIEW_ALIAS_DOMAIN.replaceAll(".", "\\.")})(/|$)`;

/** A preview the runner built, or one at a preview host of ours. Any other link a founder typed in is left alone. */
const madeByUs = or(sql`exists (select 1 from ${builtThisLink})`, sql`businesses.preview_url ~* ${OUR_PREVIEW_HOSTS}`);

/** When their newest preview was built, which may be one still held for a founder behind the link they have. */
const builtAt = sql`coalesce(greatest(
  (select max(preview_jobs.finished_at) from preview_jobs where preview_jobs.business_id = businesses.id and preview_jobs.status = 'done' and preview_jobs.preview_url <> ''),
  businesses.preview_built_at), businesses.created_at)`;

/** Opted-out businesses, and with expiry on every unpaid preview past its age. */
function expired(now: Date) {
  const cutoff = new Date(now.getTime() - UNUSED_PREVIEW_DAYS * 24 * 60 * 60 * 1000);
  return env.previewExpiry() ? or(isTurnedAway, sql`${builtAt} < ${cutoff.toISOString()}::timestamptz`) : isTurnedAway;
}

/** The previews the daily job deletes, the oldest first. */
export async function previewsDue(now: Date, limit = 20): Promise<Business[]> {
  return (await db())
    .select()
    .from(businesses)
    .where(and(ne(businesses.previewUrl, ""), not(isClient), noActiveJob, madeByUs, expired(now)))
    .orderBy(asc(builtAt))
    .limit(limit);
}

export const RETENTION_ACTOR = "daily cleanup";

const reasonFor = (lead: Business) => (turnedAway(lead) ? "They opted out." : `It was more than ${UNUSED_PREVIEW_DAYS} days old and they haven't paid.`);

async function removeExpired(lead: Business): Promise<Removal> {
  try {
    return await removePreview(lead, RETENTION_ACTOR, reasonFor(lead));
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}

export type RetentionResult = { removed: string[]; failed: { slug: string; error: string }[] };

/** One preview that can't be deleted doesn't stop the others. It is tried again the next day. */
export async function applyRetention(now: Date): Promise<RetentionResult> {
  await cancelQueuedBuilds();
  const result: RetentionResult = { removed: [], failed: [] };
  for (const lead of await previewsDue(now)) {
    const removal = await removeExpired(lead);
    if (removal.ok) result.removed.push(lead.slug);
    else result.failed.push({ slug: lead.slug, error: removal.error });
  }
  return result;
}
