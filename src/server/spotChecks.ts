import "server-only";
import { and, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { DEFAULT_SPOT_CHECK_SETTINGS, type SpotCheckSettings } from "@/lib/spotChecks";
import { isTest } from "@/lib/testBusiness";
import { record } from "./activity";
import { db } from "./db/client";
import { businesses, designerClaims, settings, spotChecks, type Business, type SpotCheck } from "./db/schema";
import { askPreview } from "./leads/previewLiveness";
import { storedSetting } from "./settings";

const SETTINGS_KEY = "spot_checks";

export async function spotCheckSettings(): Promise<SpotCheckSettings> {
  return { ...DEFAULT_SPOT_CHECK_SETTINGS, ...(await storedSetting<SpotCheckSettings>(SETTINGS_KEY)) };
}

export async function saveSpotCheckSettings(value: SpotCheckSettings, updatedBy: string) {
  const now = new Date();
  await (await db())
    .insert(settings)
    .values({ key: SETTINGS_KEY, value, updatedBy, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedBy, updatedAt: now } });
}

/**
 * Called when a preview finishes building. Picks it for a spot check at the share set on
 * the Spot checks page. A preview is picked at most once, however often it's reported.
 */
export async function maybePickForSpotCheck(lead: Business, previewUrl: string, jobId: string | null, actor: string, random = Math.random) {
  if (isTest(lead)) return false;
  const { share } = await spotCheckSettings();
  if (share <= 0 || random() >= share) return false;
  const [picked] = await (await db())
    .insert(spotChecks)
    .values({ businessId: lead.id, jobId, previewUrl })
    .onConflictDoNothing()
    .returning({ id: spotChecks.id });
  if (picked) await record(actor, "picked a preview for a spot check", { businessId: lead.id, detail: previewUrl });
  return Boolean(picked);
}

export type SpotCheckRow = { check: SpotCheck; businessName: string; slug: string };

const withBusiness = { check: spotChecks, businessName: businesses.businessName, slug: businesses.slug };

/** Spot checks waiting for a founder, oldest first so none sits until its preview expires. */
export async function openSpotChecks(): Promise<SpotCheckRow[]> {
  return (await db())
    .select(withBusiness)
    .from(spotChecks)
    .innerJoin(businesses, eq(spotChecks.businessId, businesses.id))
    .where(eq(spotChecks.status, "open"))
    .orderBy(spotChecks.sampledAt);
}


/** Rated spot checks, newest first. */
/** Spot checks of the businesses one designer took: the founders read their work by it. */
const ofDesigner = (designerId: string | undefined) =>
  designerId ? inArray(spotChecks.businessId, sql`(select ${designerClaims.businessId} from ${designerClaims} where ${designerClaims.designerId} = ${designerId})`) : undefined;

export async function reviewedSpotChecks(limit = 100, designerId?: string): Promise<SpotCheckRow[]> {
  return (await db())
    .select(withBusiness)
    .from(spotChecks)
    .innerJoin(businesses, eq(spotChecks.businessId, businesses.id))
    .where(and(eq(spotChecks.status, "done"), ofDesigner(designerId)))
    .orderBy(desc(spotChecks.reviewedAt))
    .limit(limit);
}

export type SpotCheckAverages = { checks: number; copy: number | null; typography: number | null; layout: number | null };

/** Average ratings over the last `days` days, of every business or one designer's. */
export async function spotCheckAverages(days = 30, designerId?: string): Promise<SpotCheckAverages> {
  const since = new Date(Date.now() - days * 86_400_000);
  const [row] = await (await db())
    .select({
      checks: count(),
      copy: sql<number | null>`avg(${spotChecks.copyRating})::float`,
      typography: sql<number | null>`avg(${spotChecks.typographyRating})::float`,
      layout: sql<number | null>`avg(${spotChecks.layoutRating})::float`,
    })
    .from(spotChecks)
    .where(and(eq(spotChecks.status, "done"), isNotNull(spotChecks.reviewedAt), gte(spotChecks.reviewedAt, since), ofDesigner(designerId)));
  return { checks: row?.checks ?? 0, copy: row?.copy ?? null, typography: row?.typography ?? null, layout: row?.layout ?? null };
}

export type SpotCheckReview = { copyRating: number; typographyRating: number; layoutRating: number; note: string };

export async function saveSpotCheckReview(id: string, review: SpotCheckReview, reviewer: string) {
  const [saved] = await (await db())
    .update(spotChecks)
    .set({ ...review, status: "done", reviewedBy: reviewer, reviewedAt: new Date() })
    .where(eq(spotChecks.id, id))
    .returning();
  return saved ?? null;
}

export async function skipSpotCheck(id: string, reviewer: string) {
  const [skipped] = await (await db())
    .update(spotChecks)
    .set({ status: "skipped", reviewedBy: reviewer, reviewedAt: new Date() })
    .where(and(eq(spotChecks.id, id), eq(spotChecks.status, "open")))
    .returning();
  return skipped ?? null;
}

/** GET /api/runner/spot-checks: what founders said about past previews, for the builder to learn from. */
export async function spotCheckNotes(since: Date | null, limit: number) {
  const rows = await (await db())
    .select(withBusiness)
    .from(spotChecks)
    .innerJoin(businesses, eq(spotChecks.businessId, businesses.id))
    .where(and(eq(spotChecks.status, "done"), since ? gte(spotChecks.reviewedAt, since) : undefined))
    .orderBy(desc(spotChecks.reviewedAt))
    .limit(limit);
  return rows.map(({ check, businessName, slug }) => ({
    id: check.id,
    slug,
    businessName,
    previewUrl: check.previewUrl,
    ratings: { copy: check.copyRating, typography: check.typographyRating, layout: check.layoutRating },
    note: check.note,
    reviewedBy: check.reviewedBy,
    reviewedAt: check.reviewedAt?.toISOString() ?? null,
  }));
}

/** A spot check whose preview Vercel deleted can't be rated, so the half-hourly sync passes it over (api/cron/sync). */
export async function skipGoneSpotChecks(checker: string): Promise<{ checked: number; skipped: number }> {
  const open = await openSpotChecks();
  const answers = await Promise.all(open.map((row) => askPreview(row.check.previewUrl)));
  const gone = open.filter((_, index) => answers[index].state === "gone");
  await Promise.all(gone.map((row) => skipSpotCheck(row.check.id, checker)));
  return { checked: open.length, skipped: gone.length };
}
