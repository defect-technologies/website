ALTER TABLE "businesses" ADD COLUMN "preview_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "preview_gone_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "preview_jobs" ADD COLUMN "kit_version" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "preview_jobs" SET "status" = 'failed', "step" = 'Old-kit work was retired', "finished_at" = now() WHERE "status" = 'queued' AND ("kind" = 'redeploy' OR starts_with("note", 'Rebuild only to take the newest site-kit, so the founders'' review page can point at elements in this preview.'));
