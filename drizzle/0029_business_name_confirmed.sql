ALTER TABLE "businesses" ADD COLUMN "name_confirmed_by" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Names already vouched for: the one an owner typed when they asked us, and the one a build read off the business's
-- own site (every build since Nov 16, 2026 reports it, and the lead takes it).
UPDATE "businesses" SET "name_confirmed_by" = 'owner'
FROM "inbound_requests"
WHERE "inbound_requests"."business_id" = "businesses"."id"
  AND lower(trim("inbound_requests"."business_name")) = lower(trim("businesses"."business_name"));--> statement-breakpoint
UPDATE "businesses" SET "name_confirmed_by" = 'runner'
WHERE "name_confirmed_by" = '' AND EXISTS (
  SELECT 1 FROM "preview_jobs"
  WHERE "preview_jobs"."business_id" = "businesses"."id" AND "preview_jobs"."kind" = 'preview'
    AND "preview_jobs"."status" = 'done' AND "preview_jobs"."finished_at" >= '2026-11-16T08:00:00Z'
);
