import type { Analysis } from "@fitcoach/shared"
import type { DB } from "../db/index.js"
import {
  POWER_SECONDS,
  type Session,
  type Thresholds,
  loadAthlete,
  riegel,
  shiftDate,
} from "./athlete.js"
import { mondayOf } from "./plan/engine.js"
import { type LoadDay, loadSeries, sessionLoad } from "./training-load.js"

const SPORTS = ["run", "ride", "swim"] as const
type SportKey = (typeof SPORTS)[number] | "other"

export type WeekVolume = { start: string; load: number } & Record<SportKey, number>

/** Hours per sport and total load for the last `count` Monday weeks. */
export function weeklyVolume(
  sessions: Session[],
  t: Thresholds,
  date: string,
  count: number,
  female = false
): WeekVolume[] {
  const first = shiftDate(mondayOf(date), -7 * (count - 1))
  const weeks = Array.from({ length: count }, (_, i) => ({
    start: shiftDate(first, 7 * i),
    load: 0,
    run: 0,
    ride: 0,
    swim: 0,
    other: 0,
  }))
  const byStart = new Map(weeks.map((w) => [w.start, w]))
  for (const s of sessions) {
    const week = byStart.get(mondayOf(s.date))
    if (!week) continue
    const key = SPORTS.find((x) => x === s.sport) ?? "other"
    week[key] += s.seconds / 3600
    week.load += sessionLoad(s, t, female)
  }
  const r = (n: number) => Math.round(n * 10) / 10
  return weeks.map((w) => ({
    start: w.start,
    load: Math.round(w.load),
    run: r(w.run),
    ride: r(w.ride),
    swim: r(w.swim),
    other: r(w.other),
  }))
}

export type Distribution = { low: number; moderate: number; high: number; hours: number }

/** Share of endurance time at low (Z1–2), moderate (Z3) and high (Z4–5) intensity, in percent. */
export function intensityDistribution(sessions: Session[]): Distribution | null {
  const sum = [0, 0, 0, 0, 0]
  for (const s of sessions) {
    if (!s.hrZones || !(SPORTS as readonly string[]).includes(s.sport)) continue
    for (const [i, seconds] of s.hrZones.entries()) sum[i] += seconds
  }
  const total = sum.reduce((a, b) => a + b, 0)
  if (total < 3600) return null
  const pct = (v: number) => Math.round((v / total) * 100)
  const moderate = pct(sum[2])
  const high = pct(sum[3] + sum[4])
  return { low: 100 - moderate - high, moderate, high, hours: Math.round(total / 360) / 10 }
}

/** Best average power per duration over the sessions. */
export const powerCurve = (sessions: Session[]) =>
  POWER_SECONDS.map((seconds, i) => {
    const best = Math.max(0, ...sessions.map((s) => (s.sport === "ride" ? (s.power[i] ?? 0) : 0)))
    return { seconds, watts: best > 0 ? Math.round(best) : null }
  })

const RACES = [5000, 10_000, 21_097.5, 42_195]

/** Race times from threshold pace (Riegel). Long distances assume matching endurance training. */
export const racePredictions = (t: Thresholds) =>
  t.runPace
    ? RACES.map((meters) => ({
        meters,
        seconds: Math.round(
          riegel(3600, 3_600_000 / (t.runPace as { value: number }).value, meters)
        ),
      }))
    : []

export type EfficiencyPoint = { month: string; value: number; sessions: number }

/**
 * Output per heartbeat of steady sessions, by month: rising means more speed or power at the same
 * heart rate. Rides use watts/bpm, runs metres per minute/bpm.
 */
export function efficiency(sessions: Session[], sport: "run" | "ride", t: Thresholds) {
  const months = new Map<string, number[]>()
  const limit = t.thresholdHeartRate?.value ?? Number.POSITIVE_INFINITY
  for (const s of sessions) {
    if (s.sport !== sport || s.seconds < 1800 || !s.heartRate || s.heartRate > limit * 0.95)
      continue
    const output = sport === "ride" ? s.normPower : (s.meters / s.seconds) * 60
    if (!output) continue
    const key = s.date.slice(0, 7)
    months.set(key, [...(months.get(key) ?? []), output / s.heartRate])
  }
  return [...months].map(
    ([month, v]): EfficiencyPoint => ({
      month,
      value: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100,
      sessions: v.length,
    })
  )
}

export async function loadAnalysis(db: DB, userId: string, date: string): Promise<Analysis> {
  const athlete = await loadAthlete(db, userId, date)
  const { sessions, thresholds, profile } = athlete
  const since = (days: number) => {
    const from = shiftDate(date, 1 - days)
    return sessions.filter((s) => s.date >= from)
  }
  const series: LoadDay[] = loadSeries(athlete, date).slice(-365)
  const last = series.at(-1)
  const monthAgo = series.at(-29)
  return {
    thresholds,
    weightKg: profile?.weightKg ?? null,
    series,
    /** Average weekly change in fitness over four weeks. */
    ramp: last && monthAgo ? Math.round(((last.ctl - monthAgo.ctl) / 4) * 10) / 10 : null,
    weeks: weeklyVolume(sessions, thresholds, date, 12, profile?.sex === "female"),
    distribution: intensityDistribution(since(28)),
    power: { recent: powerCurve(since(90)), year: powerCurve(since(365)) },
    predictions: racePredictions(thresholds),
    efficiency: {
      run: efficiency(since(365), "run", thresholds),
      ride: efficiency(since(365), "ride", thresholds),
    },
  }
}
