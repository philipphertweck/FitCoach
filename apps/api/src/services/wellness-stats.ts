import {
  PERIOD_DAYS,
  type WellnessMetric,
  WellnessMetricSchema,
  type WellnessPeriod,
} from "@fitcoach/shared"
import type { DB } from "../db/index.js"
import type { DailyWellness } from "../db/schema.js"
import { loadWellness } from "./wellness.js"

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

const NORMAL_DAYS = 60
// Still change during the day (same rule as settledWellness for the recap): today's value is shown
// but kept out of average, trend and the AI note, so a morning reading doesn't skew them.
export const INTRADAY = new Set<WellnessMetric>(["stress", "rhr", "calories"])
const UNIT: Record<Exclude<WellnessMetric, "sleep">, string> = {
  hrv: "ms",
  battery: "/100",
  stress: "",
  rhr: "bpm",
  respiration: "/min",
  spo2: "%",
  calories: "kcal",
}

export type History = {
  metric: WellnessMetric
  period: WellnessPeriod
  unit: string
  points: Point[]
  today: number | null
  normal: { low: number; high: number } | null
  average: number | null
  trend: Trend | null
}

const shiftDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)

const sleepUnit = (rows: DailyWellness[]) =>
  rows.some((r) => r.sleepScore != null) ? "score" : "h"

const series = (metric: WellnessMetric, rows: DailyWellness[], unit: "score" | "h"): Point[] =>
  rows.flatMap((r) => {
    const value = metricValue(metric, r, unit)
    return value == null ? [] : [{ date: r.date, value }]
  })

const lastDays = (rows: DailyWellness[], date: string, days: number) => {
  const from = shiftDays(date, -(days - 1))
  return rows.filter((r) => r.date >= from && r.date <= date)
}

/** Normal range of every metric from rows covering the last 60 days. */
export function computeNormals(
  rows: DailyWellness[]
): Record<WellnessMetric, { low: number; high: number } | null> {
  const unit = sleepUnit(rows)
  return Object.fromEntries(
    WellnessMetricSchema.options.map((m) => {
      const n = normalRange(series(m, rows, unit).map((p) => p.value))
      return [m, n && { low: n.low, high: n.high }]
    })
  ) as Record<WellnessMetric, { low: number; high: number } | null>
}

/** Series, normal range (last 60 days), average and trend of one metric for one period. */
export async function loadHistory(
  db: DB,
  userId: string,
  metric: WellnessMetric,
  period: WellnessPeriod,
  date: string
): Promise<History & { sd: number | null }> {
  const days = PERIOD_DAYS[period]
  const rows = await loadWellness(db, userId, date, Math.max(days, NORMAL_DAYS))
  const inPeriod = lastDays(rows, date, days)
  const unit = sleepUnit(inPeriod)
  const points = series(metric, inPeriod, unit)
  const settled = INTRADAY.has(metric) ? points.filter((p) => p.date !== date) : points
  const normal = normalRange(
    series(metric, lastDays(rows, date, NORMAL_DAYS), unit).map((p) => p.value)
  )
  const sd = normal?.sd ?? null
  return {
    metric,
    period,
    unit: metric === "sleep" ? unit : UNIT[metric],
    points,
    today: points.find((p) => p.date === date)?.value ?? null,
    normal: normal && { low: normal.low, high: normal.high },
    average: settled.length ? mean(settled.map((p) => p.value)) : null,
    trend: trend(settled, sd),
    sd,
  }
}
