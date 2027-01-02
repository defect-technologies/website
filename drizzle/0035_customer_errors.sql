CREATE TABLE "customer_error_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"error_id" uuid NOT NULL,
	"email" text NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"told_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "customer_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fingerprint" text NOT NULL,
	"source" text NOT NULL,
	"name" text NOT NULL,
	"message" text NOT NULL,
	"stack" text DEFAULT '' NOT NULL,
	"route" text NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"flag_id" uuid,
	"fixed_at" timestamp with time zone,
	"fix_commit" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_error_people" ADD CONSTRAINT "customer_error_people_error_id_customer_errors_id_fk" FOREIGN KEY ("error_id") REFERENCES "public"."customer_errors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_errors" ADD CONSTRAINT "customer_errors_flag_id_flags_id_fk" FOREIGN KEY ("flag_id") REFERENCES "public"."flags"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_error_people_once" ON "customer_error_people" USING btree ("error_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_errors_fingerprint" ON "customer_errors" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "customer_errors_flag" ON "customer_errors" USING btree ("flag_id");