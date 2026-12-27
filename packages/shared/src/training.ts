import { z } from "zod"
import type { GuidelineSource } from "./wellness"

export const PlanSportSchema = z.enum(["run", "ride", "run_ride", "triathlon"])
export type PlanSport = z.infer<typeof PlanSportSchema>

export const EventSportSchema = z.enum(["run", "ride", "triathlon"])
export type EventSport = z.infer<typeof EventSportSchema>

export type Discipline = "run" | "ride" | "swim"
/** "triathlon" = more than one discipline: a brick session or the race itself. */
export type WorkoutSport = Discipline | "triathlon"

export const PlanGoalSchema = z.enum(["event", "base", "faster", "comeback", "maintain"])
export type PlanGoal = z.infer<typeof PlanGoalSchema>

export const PlanLevelSchema = z.enum(["recreational", "competitive"])
export type PlanLevel = z.infer<typeof PlanLevelSchema>

export const PhaseSchema = z.enum(["base", "build", "peak", "taper", "race", "recovery"])
export type Phase = z.infer<typeof PhaseSchema>

export const WorkoutTypeSchema = z.enum([
  "recovery",
  "endurance",
  "long",
  "tempo",
  "threshold",
  "vo2",
  "race_pace",
  "brick",
  "event",
])
export type WorkoutType = z.infer<typeof WorkoutTypeSchema>

/** Why the engine changed or shaped a workout; the UI explains each one. */
export const PlanReasonSchema = z.enum([
  "recovery_week",
  "taper",
  "low_readiness",
  "strained",
  "day_changed",
  "picked",
  "easing_in",
  "run_cap",
])
export type PlanReason = z.infer<typeof PlanReasonSchema>

const minutes = z.number().int().min(0).max(600)
/** Minutes available per weekday, Monday first. */
export const AvailabilitySchema = z
  .array(minutes)
  .length(7)
  .refine((a) => a.filter((m) => m >= 20).length >= 2, "At least two training days")

/** One line of plain text: names come from files and web pages and end up in prompts. */
const oneLine = z
  .string()
  .max(1000)
  .transform((s) => s.replace(/[\p{C}\s]+/gu, " ").trim())
  .pipe(z.string().max(200))

const MAX_PLAN_DAYS = 730
export const MAX_PLAN_EVENTS = 10

/** Sports of the events a plan can prepare for. */
export const PLAN_SPORTS: Record<PlanSport, EventSport[]> = {
  run: ["run"],
  ride: ["ride"],
  run_ride: ["run", "ride"],
  triathlon: ["triathlon", "run", "ride"],
}

/** One route of an event. */
export const RaceOptionSchema = z.object({
  distanceKm: z.number().positive().max(2000).nullable(),
  elevationM: z.number().min(0).max(50_000).nullable(),
  /** Races over a fixed time, such as 24 hours. */
  durationHours: z.number().positive().max(48).nullish(),
})
export type RaceOption = z.infer<typeof RaceOptionSchema>

export const PlanEventSchema = RaceOptionSchema.extend({
  name: oneLine.pipe(z.string().min(1)),
  sport: EventSportSchema,
  date: z.iso.date(),
})
export type PlanEvent = z.infer<typeof PlanEventSchema>

export const CreatePlanSchema = z
  .object({
    sport: PlanSportSchema,
    goal: PlanGoalSchema,
    level: PlanLevelSchema,
    availability: AvailabilitySchema,
    /** One or more goals; the plan works towards one after the other. */
    events: z
      .array(PlanEventSchema)
      .max(MAX_PLAN_EVENTS)
      .transform((e) => [...e].sort((a, b) => a.date.localeCompare(b.date))),
    /** Browser-local today. */
    date: z.iso.date(),
  })
  .refine((p) => (p.goal === "event") === p.events.length > 0, "Events and goal do not match")
  .refine((p) => p.events.every((e) => e.date > p.date), "Events must be in the future")
  .refine(
    (p) =>
      p.events.every((e) => Date.parse(e.date) - Date.parse(p.date) <= MAX_PLAN_DAYS * 86_400_000),
    "Events must be within two years"
  )
  .refine(
    (p) => new Set(p.events.map((e) => e.date)).size === p.events.length,
    "Only one event per day"
  )
  .refine(
    (p) => p.events.every((e) => PLAN_SPORTS[p.sport].includes(e.sport)),
    "Event sport does not match the plan"
  )
export type CreatePlan = z.infer<typeof CreatePlanSchema>

/** Workouts an athlete can choose for a day; the others only make sense inside the plan. */
export const PICK_TYPES = ["recovery", "endurance", "long", "tempo", "threshold", "vo2"] as const
export const PICK_SPORTS = ["run", "ride", "swim"] as const
const WorkoutPickSchema = z.object({ sport: z.enum(PICK_SPORTS), type: z.enum(PICK_TYPES) })
export type WorkoutPick = z.infer<typeof WorkoutPickSchema>

export const DayChangeSchema = z
  .object({
    day: z.iso.date(),
    /** null = back to the weekly default */
    minutes: minutes.nullable(),
    easy: z.boolean().default(false),
    /** The athlete's own choice of workout for this day. */
    pick: WorkoutPickSchema.optional(),
    date: z.iso.date(),
  })
  .refine((c) => !c.pick || (c.minutes ?? 0) >= 20, "A chosen workout needs at least 20 minutes")
export type DayChange = z.infer<typeof DayChangeSchema>

const MAX_DAYS_OFF = 90
export const TimeOffSchema = z
  .object({ from: z.iso.date(), to: z.iso.date(), kind: z.enum(["holiday", "sick"]) })
  .refine((t) => {
    const days = (Date.parse(t.to) - Date.parse(t.from)) / 86_400_000
    return days >= 0 && days < MAX_DAYS_OFF
  }, "Time off must last 1 to 90 days")
export type TimeOff = z.infer<typeof TimeOffSchema>
/** Replaces the whole list. */
export const SetTimeOffSchema = z.object({
  timeOff: z.array(TimeOffSchema).max(20),
  date: z.iso.date(),
})

/** How the athlete feels today: 1 fresh, 2 normal, 3 worn out; null clears it. */
export const FeelingSchema = z.object({
  feeling: z.number().int().min(1).max(3).nullable(),
  date: z.iso.date(),
})

export const FtpSchema = z.object({
  /** null = back to the estimate */
  watts: z.number().int().min(50).max(600).nullable(),
  date: z.iso.date(),
})

export type Target = { low: number; high: number }
export type Step = {
  kind: "warmup" | "work" | "rest" | "steady" | "cooldown"
  minutes: number
  /** 1–5; 3 = tempo, 4 = threshold, 5 = VO2max */
  zone: number
  /** Set on every step of a repeated block. */
  repeat?: number
  discipline?: Discipline
  power?: Target
  /** seconds per km (run) or per 100 m (swim); low = faster */
  pace?: Target
  heartRate?: Target
  /** Pedal revolutions per minute. */
  cadence?: Target
}

export type PlanWorkout = {
  id: string
  date: string
  sport: WorkoutSport
  type: WorkoutType
  minutes: number
  load: number
  phase: Phase
  reason: PlanReason | null
  status: "planned" | "done" | "missed"
  rating: number | null
  steps: Step[]
}

export type ReadinessLevel = "good" | "moderate" | "low" | "unknown"
export type ReadinessSignal = {
  key: "hrv" | "rhr" | "sleep" | "form" | "feeling"
  ok: boolean
  value: number
}
export type Readiness = { level: ReadinessLevel; signals: ReadinessSignal[] }
/** Body signals that were off on several of the last days. */
export type StrainSignal = Extract<ReadinessSignal["key"], "hrv" | "rhr" | "sleep">

export type PlanWeek = {
  start: string
  phase: Phase
  recovery: boolean
  load: number
  /** Training time without events: planned plus done; only what was done for past weeks. */
  minutes: number
  doneMinutes: number
  /** Fitness (42-day load) at the end of the week; expected for weeks to come. */
  fitness: number
  /** `fitness` on the 0–50 level scale. */
  level: number
}

/** A goal event with the level (0–50) it asks for and the one the plan leads to. */
export type PlanGoalEvent = PlanEvent & {
  hours: number
  targetLevel: number
  /** null once the event is over */
  expectedLevel: number | null
  /** Weekly hours that would lead to the target level. */
  targetHours: number
}

export type DayChanges = Record<string, { minutes: number; easy: boolean; pick?: WorkoutPick }>

type WorkoutBrief = Pick<PlanWorkout, "sport" | "type" | "minutes">
/** One day that the latest re-planning changed; null = rest day. */
export type PlanChange = { date: string; before: WorkoutBrief | null; after: WorkoutBrief | null }

export type PlanView = {
  sport: PlanSport
  goal: PlanGoal
  level: PlanLevel
  availability: number[]
  /** By date; events that are over stay in the list. */
  events: PlanGoalEvent[]
  /** Level now, and at the end of the outlook. */
  fitnessLevel: { current: number; outlook: number }
  dayChanges: DayChanges
  timeOff: TimeOff[]
  /** What the latest re-planning changed within the days that were already planned. */
  changes: PlanChange[]
  startDate: string
  workouts: PlanWorkout[]
  weeks: PlanWeek[]
}

export type TrainingLoad = { atl: number; ctl: number; tsb: number }
export type Overview = {
  readiness: Readiness
  /** Early warning: what was off for days; empty = no warning. */
  strain: StrainSignal[]
  load: TrainingLoad | null
  /**
   * FTP in use, and the estimate from the last months. `rides` = steady rides it is projected from;
   * 0 = best effort, which is only a lower limit.
   */
  ftp: {
    value: number | null
    source: "profile" | "estimated" | null
    estimate: { watts: number; date: string; rides: number } | null
    weightKg: number | null
  }
  plan: PlanView | null
}

type Threshold = { value: number; source: "profile" | "estimated" } | null
type PowerPoint = { seconds: number; watts: number | null }
type EfficiencyPoint = { month: string; value: number; sessions: number }
export type Analysis = {
  thresholds: {
    maxHeartRate: Threshold
    restingHeartRate: number
    /** Heart rate at threshold. */
    thresholdHeartRate: Threshold
    ftp: Threshold
    /** Run threshold pace, s/km. */
    runPace: Threshold
    /** Critical swim speed as pace, s/100 m. */
    swimPace: Threshold
  }
  weightKg: number | null
  series: (TrainingLoad & { date: string; load: number })[]
  /** Average weekly change in fitness over four weeks. */
  ramp: number | null
  /** Hours per sport and total load per Monday week. */
  weeks: { start: string; load: number; run: number; ride: number; swim: number; other: number }[]
  distribution: { low: number; moderate: number; high: number; hours: number } | null
  power: { recent: PowerPoint[]; year: PowerPoint[] }
  predictions: { meters: number; seconds: number }[]
  efficiency: { run: EfficiencyPoint[]; ride: EfficiencyPoint[] }
}

export const EventInputSchema = PlanEventSchema.omit({ durationHours: true }).extend({
  location: oneLine.nullable(),
  url: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .nullable(),
})
export type EventInput = z.infer<typeof EventInputSchema>

export type RaceEvent = EventInput & {
  id: string
  country: string | null
  /** false = date expected but not verified on the organiser's page */
  confirmed: boolean
  own: boolean
  /** Routes to choose from. */
  options?: RaceOption[]
}

const doi = (id: string) => `https://doi.org/${id}`

/** Evidence behind the planning rules; DOIs checked against Crossref 2026-12-22. */
export const TRAINING_SOURCES = {
  intensity: {
    label: "Rosenblat et al. 2025, Sports Med",
    title:
      "Which training intensity distribution intervention will produce the greatest improvements in maximal oxygen uptake and time-trial performance in endurance athletes? (network meta-analysis)",
    url: doi("10.1007/s40279-024-02149-3"),
  },
  intervals: {
    label: "Rosenblat et al. 2020, Sports Med",
    title:
      "Effect of high-intensity interval training versus sprint interval training on time-trial performance",
    url: doi("10.1007/s40279-020-01264-1"),
  },
  taper: {
    label: "Wang et al. 2023, PLOS ONE",
    title:
      "Effects of tapering on performance in endurance athletes: a systematic review and meta-analysis",
    url: doi("10.1371/journal.pone.0282838"),
  },
  runSpike: {
    label: "Schuster Brandt Frandsen et al. 2025, Br J Sports Med",
    title:
      "How much running is too much? Identifying high-risk running sessions in a 5200-person cohort study",
    url: doi("10.1136/bjsports-2024-109380"),
  },
  recovery: {
    label: "Nuuttila et al. 2022, Med Sci Sports Exerc",
    title:
      "Individualized endurance training based on recovery and training status in recreational runners",
    url: doi("10.1249/MSS.0000000000002968"),
  },
  feeling: {
    label: "Saw et al. 2016, Br J Sports Med",
    title:
      "Monitoring the athlete training response: subjective self-reported measures trump commonly used objective measures: a systematic review",
    url: doi("10.1136/bjsports-2015-094758"),
  },
  hrv: {
    label: "Düking et al. 2021, J Sci Med Sport",
    title:
      "Monitoring and adapting endurance training on the basis of heart rate variability (meta-analysis)",
    url: doi("10.1016/j.jsams.2021.04.012"),
  },
  ftp: {
    label: "Jeffries et al. 2021, J Strength Cond Res",
    title: "Functional threshold power is not equivalent to lactate parameters in trained cyclists",
    url: doi("10.1519/jsc.0000000000003203"),
  },
  model: {
    label: "Hellard et al. 2006, J Sports Sci",
    title: "Assessing the limitations of the Banister model in monitoring training",
    url: doi("10.1080/02640410500244697"),
  },
  cadence: {
    label: "Hansen & Rønnestad 2017, Int J Sports Physiol Perform",
    title: "Effects of cycling training at imposed low cadences: a systematic review",
    url: doi("10.1123/ijspp.2016-0574"),
  },
  fuel: {
    label: "Jeukendrup 2014, Sports Med",
    title: "A step towards personalized sports nutrition: carbohydrate intake during exercise",
    url: doi("10.1007/s40279-014-0148-z"),
  },
} satisfies Record<string, GuidelineSource>
export type TrainingSource = keyof typeof TRAINING_SOURCES
