import type { Discipline, PlanLevel, Step, WorkoutSport, WorkoutType } from "@fitcoach/shared"
import type { Thresholds } from "../athlete.js"

/** Share of threshold intensity per zone (1–5), used to estimate a workout's load. */
const INTENSITY = [0, 0.55, 0.68, 0.84, 0.97, 1.1]

export const HARD: ReadonlySet<WorkoutType> = new Set(["tempo", "threshold", "vo2", "race_pace"])

export const totalMinutes = (steps: Step[]) =>
  steps.reduce((sum, s) => sum + s.minutes * (s.repeat ?? 1), 0)

export const stepsLoad = (steps: Step[]) =>
  Math.round(
    steps.reduce(
      (sum, s) => sum + ((s.minutes * (s.repeat ?? 1)) / 60) * INTENSITY[s.zone] ** 2 * 100,
      0
    )
  )

function intervals(
  minutes: number,
  work: number,
  rest: number,
  zone: number,
  maxReps: number
): Step[] {
  const short = minutes < 50
  const warmup = short ? 10 : 15
  let cooldown = short ? 5 : 10
  const room = minutes - warmup - cooldown
  const repeat = Math.max(1, Math.min(maxReps, Math.floor(room / (work + rest))))
  let steady = room - repeat * (work + rest)
  if (steady < 10) {
    cooldown += steady
    steady = 0
  }
  return [
    { kind: "warmup", minutes: warmup, zone: 2 },
    { kind: "work", minutes: work, zone, repeat },
    { kind: "rest", minutes: rest, zone: 1, repeat },
    ...(steady ? [{ kind: "steady" as const, minutes: steady, zone: 2 }] : []),
    { kind: "cooldown", minutes: cooldown, zone: 1 },
  ]
}

export type WorkoutSpec = {
  type: WorkoutType
  sport: WorkoutSport
  minutes: number
  level: PlanLevel
  /** Zone the target event is raced in. */
  raceZone: number
  /** Finish long sessions at tempo (peak phase). */
  fastFinish?: boolean
}

/** Structure of a workout; always adds up to `minutes`. Work intervals are ≥ 4 min (Rosenblat 2020). */
export function buildSteps(w: WorkoutSpec): Step[] {
  const { minutes } = w
  const steady = (zone: number, m = minutes): Step => ({ kind: "steady", minutes: m, zone })
  const strong = w.level === "competitive"
  switch (w.type) {
    case "recovery":
      return [steady(1)]
    case "tempo":
      return intervals(minutes, 10, 3, 3, 4)
    case "threshold":
      return intervals(minutes, 8, 3, 4, strong ? 5 : 4)
    case "vo2":
      return intervals(minutes, 4, 3, 5, strong ? 6 : 5)
    case "race_pace":
      return intervals(minutes, 10, 3, w.raceZone, 4)
    case "event":
      return [steady(w.raceZone)]
    case "brick": {
      const run = Math.min(20, Math.round(minutes / 4))
      return [
        { ...steady(2, minutes - run), discipline: "ride" },
        { ...steady(3, run), discipline: "run" },
      ]
    }
    case "long":
      if (w.fastFinish && minutes >= 60) {
        const fast = Math.round(minutes / 20) * 5
        return [steady(2, minutes - fast), steady(3, fast)]
      }
      return [steady(2)]
    case "endurance":
      return [steady(2)]
  }
}

// Percent of threshold per zone 1–5 (common coaching ranges, rule of thumb).
const POWER = [
  [45, 55],
  [56, 75],
  [76, 90],
  [91, 105],
  [106, 120],
]
const RUN_SPEED = [
  [68, 77],
  [78, 88],
  [89, 95],
  [96, 102],
  [103, 110],
]
const SWIM_SPEED = [
  [75, 82],
  [83, 92],
  [93, 97],
  [98, 102],
  [103, 108],
]
// No zone 5: heart rate lags too far behind in short intervals to steer by.
const HEART_RATE = [[65, 80], [81, 89], [90, 94], [95, 102], null]

/** Easy running pace (middle of zone 2) in s/km. */
export const easyRunPace = (thresholdPace: number) => thresholdPace / 0.83

/** Adds personal targets (watts, pace, heart rate) to each step. */
export function withTargets(steps: Step[], sport: WorkoutSport, t: Thresholds): Step[] {
  return steps.map((s) => {
    const discipline: Discipline | null = s.discipline ?? (sport === "triathlon" ? null : sport)
    const share = (base: number, table: (number[] | null)[]) => {
      const r = table[s.zone - 1]
      return r
        ? { low: Math.round((base * r[0]) / 100), high: Math.round((base * r[1]) / 100) }
        : undefined
    }
    // Faster = fewer seconds, so the upper speed bound gives the lower pace value.
    const pace = (base: number, table: number[][]) => {
      const [slow, fast] = table[s.zone - 1]
      return { low: Math.round((base / fast) * 100), high: Math.round((base / slow) * 100) }
    }
    const out: Step = { ...s }
    if (discipline === "ride" && t.ftp) out.power = share(t.ftp.value, POWER)
    if (discipline === "run" && t.runPace) out.pace = pace(t.runPace.value, RUN_SPEED)
    if (discipline === "swim" && t.swimPace) out.pace = pace(t.swimPace.value, SWIM_SPEED)
    // Wrist heart rate is unreliable in water.
    if (discipline && discipline !== "swim" && t.thresholdHeartRate)
      out.heartRate = share(t.thresholdHeartRate.value, HEART_RATE)
    return out
  })
}
