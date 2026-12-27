ALTER TABLE "daily_wellness" ADD COLUMN "feeling" integer;--> statement-breakpoint
ALTER TABLE "training_plans" ADD COLUMN "time_off" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "training_plans" ADD COLUMN "changes" jsonb DEFAULT '[]'::jsonb NOT NULL;