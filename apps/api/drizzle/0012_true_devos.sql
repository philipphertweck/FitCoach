CREATE TABLE "planned_workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"sport" text NOT NULL,
	"type" text NOT NULL,
	"minutes" integer NOT NULL,
	"load" integer NOT NULL,
	"phase" text NOT NULL,
	"reason" text,
	"steps" jsonb NOT NULL,
	"rating" integer,
	CONSTRAINT "planned_workouts_user_id_date_unique" UNIQUE("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "race_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sport" text NOT NULL,
	"date" date NOT NULL,
	"location" text,
	"distance_km" real,
	"elevation_m" real,
	"url" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "race_events_user_id_name_date_unique" UNIQUE("user_id","name","date")
);
--> statement-breakpoint
CREATE TABLE "training_plans" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"sport" text NOT NULL,
	"goal" text NOT NULL,
	"level" text NOT NULL,
	"availability" jsonb NOT NULL,
	"event" jsonb,
	"day_changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"start_date" date NOT NULL,
	"built_for" date,
	"build_hash" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_profiles" ADD COLUMN "threshold_heart_rate" integer;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD COLUMN "threshold_pace_seconds_per_km" integer;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD COLUMN "swim_pace_seconds_per_100m" integer;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD CONSTRAINT "planned_workouts_user_id_training_plans_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."training_plans"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "race_events" ADD CONSTRAINT "race_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_plans" ADD CONSTRAINT "training_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;