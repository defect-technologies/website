ALTER TYPE "public"."message_kind" ADD VALUE 'automatic';--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "plan_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "bounced_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "report_stopped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "sender_check" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_requests" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "preview_jobs" ADD COLUMN "faults" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "preview_jobs" ADD COLUMN "reporting_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "preview_jobs" ADD COLUMN "next_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "preview_jobs" ADD COLUMN "next_note_by" text DEFAULT '' NOT NULL;