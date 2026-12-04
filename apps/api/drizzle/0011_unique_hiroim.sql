CREATE TABLE "wellness_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"period" text NOT NULL,
	"input_hash" text NOT NULL,
	"content" text NOT NULL,
	"tokens_used" integer,
	"generated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wellness_notes_user_id_metric_period_unique" UNIQUE("user_id","metric","period")
);
--> statement-breakpoint
ALTER TABLE "daily_wellness" ADD COLUMN "respiration_avg" real;--> statement-breakpoint
ALTER TABLE "daily_wellness" ADD COLUMN "spo2_avg" integer;--> statement-breakpoint
ALTER TABLE "garmin_sync" ADD COLUMN "history_backfilled_at" timestamp;--> statement-breakpoint
ALTER TABLE "wellness_notes" ADD CONSTRAINT "wellness_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;