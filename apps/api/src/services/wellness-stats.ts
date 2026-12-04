import type { WellnessMetric } from "@fitcoach/shared"
import type { DailyWellness } from "../db/schema.js"

export type Point = { date: string; value: number }
export type Normal = { low: number; high: number; mean: number; sd: number }
export type Trend = "rising" | "falling" | "stable"

const DAY = 86_400_000
const MIN_NORMAL_VALUES = 14

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const popSd = (v: number[]) => {
  const m = mean(v)
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2)))
}

/** Personal normal range: mean ± 1 population SD; null below 14 values. */
export function normalRange(values: number[]): Normal | null {
  if (values.length < MIN_NORMAL_VALUES) return null
  const m = mean(values)
  const sd = popSd(values)
  return { mean: m, sd, low: m - sd, high: m + sd }
}

/** Least-squares change across the period, compared with half a reference SD. */
export function trend(points: Point[], sd: number | null): Trend | null {
  if (points.length < 3) return null
  const t0 = Date.parse(points[0].date)
  const xs = points.map((p) => (Date.parse(p.date) - t0) / DAY)
  const ys = points.map((p) => p.value)
  const mx = mean(xs)
  const my = mean(ys)
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0)
  const slope = sxx === 0 ? 0 : xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx
  const change = slope * xs[xs.length - 1] // xs[0] is 0
  const ref = sd && sd > 0 ? sd : popSd(ys)
  if (ref === 0 || Math.abs(change) <= 0.5 * ref) return "stable"
  return change > 0 ? "rising" : "falling"
}

const monday = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** One point per Monday-week (mean of its days), in input order. */
export function weeklyAverages(points: Point[]): Point[] {
  const weeks = new Map<string, number[]>()
  for (const p of points) {
    const k = monday(p.date)
    weeks.set(k, [...(weeks.get(k) ?? []), p.value])
  }
  return [...weeks].map(([date, v]) => ({ date, value: mean(v) }))
}

const COLUMN = {
  hrv: "hrvLastNight",
  battery: "bodyBatteryAtWake",
  stress: "stressAvg",
  rhr: "restingHeartRate",
  respiration: "respirationAvg",
  spo2: "spo2Avg",
  calories: "caloriesTotal",
} as const satisfies Record<Exclude<WellnessMetric, "sleep">, keyof DailyWellness>

/** The charted value of a metric; sleep is the score, or hours when no score exists. */
export function metricValue(
  metric: WellnessMetric,
  row: DailyWellness,
  sleepUnit: "score" | "h"
): number | null {
  if (metric !== "sleep") return row[COLUMN[metric]]
  if (sleepUnit === "score") return row.sleepScore
  return row.sleepSeconds == null ? null : row.sleepSeconds / 3600
}
