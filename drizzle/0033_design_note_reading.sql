CREATE TABLE "font_bans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family" text NOT NULL,
	"role" text,
	"words" text NOT NULL,
	"by" text NOT NULL,
	"board_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "design_boards" ADD COLUMN "reading" jsonb;--> statement-breakpoint
ALTER TABLE "font_bans" ADD CONSTRAINT "font_bans_board_id_design_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."design_boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "font_bans_family_role" ON "font_bans" USING btree (lower("family"),coalesce("role", ''));