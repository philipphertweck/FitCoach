import type {
  DayChanges,
  EventSport,
  Phase,
  PlanChange,
  PlanEvent,
  PlanGoal,
  PlanLevel,
  PlanReason,
  PlanSport,
  Step,
  TimeOff,
  WorkoutSport,
  WorkoutType,
} from "@fitcoach/shared"
import {
  date,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").unique().notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    provider: text("provider").notNull(),
    encryptedKey: text("encrypted_key").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.provider)]
)

export const garminSync = pgTable("garmin_sync", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("idle"),
  lastSyncedAt: timestamp("last_synced_at"),
  lastError: text("last_error"),
  keyExpiresAt: timestamp("key_expires_at"),
  importedAt: timestamp("imported_at"),
  // null on accounts connected before the 2-year import: the next sync backfills once
  historyBackfilledAt: timestamp("history_backfilled_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const dailyWellness = pgTable(
  "daily_wellness",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    date: date("date").notNull(),
    sleepScore: integer("sleep_score"),
    sleepSeconds: integer("sleep_seconds"),
    deepSleepSeconds: integer("deep_sleep_seconds"),
    remSleepSeconds: integer("rem_sleep_seconds"),
    lightSleepSeconds: integer("light_sleep_seconds"),
    awakeSeconds: integer("awake_seconds"),
    sleepStart: timestamp("sleep_start"),
    sleepEnd: timestamp("sleep_end"),
    hrvLastNight: integer("hrv_last_night"),
    hrvWeeklyAvg: integer("hrv_weekly_avg"),
    hrvStatus: text("hrv_status"),
    bodyBatteryCharged: integer("body_battery_charged"),
    bodyBatteryAtWake: integer("body_battery_at_wake"),
    bodyBatteryCurrent: integer("body_battery_current"),
    stressAvg: integer("stress_avg"),
    restingHeartRate: integer("resting_heart_rate"),
    respirationAvg: real("respiration_avg"),
    spo2Avg: integer("spo2_avg"),
    caloriesTotal: integer("calories_total"),
    caloriesActive: integer("calories_active"),
    caloriesResting: integer("calories_resting"),
    // entered by the athlete: 1 fresh, 2 normal, 3 worn out
    feeling: integer("feeling"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.date)]
)

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    externalId: text("external_id").notNull(),
    source: text("source").notNull().default("garmin"),
    name: text("name"),
    sportType: text("sport_type").notNull(),
    startDate: timestamp("start_date").notNull(),
    durationSeconds: integer("duration_seconds"),
    distanceMeters: real("distance_meters"),
    elevationMeters: real("elevation_meters"),
    averageHeartRate: integer("average_heart_rate"),
    maxHeartRate: integer("max_heart_rate"),
    averagePaceSecondsPerKm: integer("average_pace_seconds_per_km"),
    sufferScore: integer("suffer_score"),
    perceivedExertion: integer("perceived_exertion"),
    calories: integer("calories"),
    rawData: jsonb("raw_data"),
    rawDataHash: text("raw_data_hash"),
    streamData: jsonb("stream_data"),
    aiInsight: text("ai_insight"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.externalId, table.source)]
)

export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  sex: text("sex"),
  weightKg: real("weight_kg"),
  heightCm: real("height_cm"),
  maxHeartRate: integer("max_heart_rate"),
  ftpWatts: integer("ftp_watts"),
  vo2max: real("vo2max"),
  thresholdHeartRate: integer("threshold_heart_rate"),
  thresholdPaceSecondsPerKm: integer("threshold_pace_seconds_per_km"),
  swimPaceSecondsPer100m: integer("swim_pace_seconds_per_100m"),
  goals: text("goals"),
  preferences: text("preferences"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const chatSessions = pgTable("chat_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  title: text("title").notNull().default("New chat"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const chatHistory = pgTable("chat_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  sessionId: uuid("session_id").references(() => chatSessions.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  tokensUsed: integer("tokens_used"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const weeklyReports = pgTable(
  "weekly_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    weekStart: date("week_start").notNull(),
    summary: text("summary").notNull(),
    metrics: jsonb("metrics").notNull(),
    generatedAt: timestamp("generated_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.weekStart)]
)

export const dailyRecommendations = pgTable(
  "daily_recommendations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    date: date("date").notNull(),
    inputHash: text("input_hash").notNull(),
    content: text("content").notNull(),
    tokensUsed: integer("tokens_used"),
    generatedAt: timestamp("generated_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.date)]
)

export const wellnessNotes = pgTable(
  "wellness_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    metric: text("metric").notNull(),
    period: text("period").notNull(),
    inputHash: text("input_hash").notNull(),
    content: text("content").notNull(),
    tokensUsed: integer("tokens_used"),
    generatedAt: timestamp("generated_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.metric, table.period)]
)

export const trainingPlans = pgTable("training_plans", {
  // one active plan per user; creating a new one replaces it
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  sport: text("sport").$type<PlanSport>().notNull(),
  goal: text("goal").$type<PlanGoal>().notNull(),
  level: text("level").$type<PlanLevel>().notNull(),
  availability: jsonb("availability").$type<number[]>().notNull(),
  // only filled by plans from before there could be several events; read through planEvents()
  event: jsonb("event").$type<PlanEvent>(),
  events: jsonb("events").$type<PlanEvent[]>().notNull().default([]),
  dayChanges: jsonb("day_changes").$type<DayChanges>().notNull().default({}),
  timeOff: jsonb("time_off").$type<TimeOff[]>().notNull().default([]),
  // what the latest build changed, shown to the athlete
  changes: jsonb("changes").$type<PlanChange[]>().notNull().default([]),
  startDate: date("start_date").notNull(),
  // last date the workouts were built for, and a hash of that result
  builtFor: date("built_for"),
  buildHash: text("build_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const plannedWorkouts = pgTable(
  "planned_workouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => trainingPlans.userId, { onDelete: "cascade" })
      .notNull(),
    date: date("date").notNull(),
    sport: text("sport").$type<WorkoutSport>().notNull(),
    type: text("type").$type<WorkoutType>().notNull(),
    minutes: integer("minutes").notNull(),
    load: integer("load").notNull(),
    phase: text("phase").$type<Phase>().notNull(),
    reason: text("reason").$type<PlanReason>(),
    steps: jsonb("steps").$type<Step[]>().notNull(),
    // 1 too easy, 2 right, 3 too hard
    rating: integer("rating"),
  },
  (table) => [unique().on(table.userId, table.date)]
)

export const raceEvents = pgTable(
  "race_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    sport: text("sport").$type<EventSport>().notNull(),
    date: date("date").notNull(),
    location: text("location"),
    distanceKm: real("distance_km"),
    elevationM: real("elevation_m"),
    url: text("url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [unique().on(table.userId, table.name, table.date)]
)

export type TrainingPlan = typeof trainingPlans.$inferSelect
export type PlannedWorkout = typeof plannedWorkouts.$inferSelect
export type UserProfile = typeof userProfiles.$inferSelect
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type ApiKey = typeof apiKeys.$inferSelect
export type GarminSync = typeof garminSync.$inferSelect
export type DailyWellness = typeof dailyWellness.$inferSelect
export type NewDailyWellness = typeof dailyWellness.$inferInsert
export type Activity = typeof activities.$inferSelect
export type NewActivity = typeof activities.$inferInsert
export type ChatSession = typeof chatSessions.$inferSelect
export type ChatHistoryEntry = typeof chatHistory.$inferSelect
export type WeeklyReport = typeof weeklyReports.$inferSelect
export type DailyRecommendation = typeof dailyRecommendations.$inferSelect
export type WellnessNote = typeof wellnessNotes.$inferSelect
