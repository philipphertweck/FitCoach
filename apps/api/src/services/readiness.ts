import type { Readiness, ReadinessSignal, StrainSignal } from "@fitcoach/shared"
import type { DailyWellness } from "../db/schema.js"
import { shiftDate } from "./athlete.js"
import { normalRange } from "./wellness-stats.js"

const values = (rows: DailyWellness[], key: "hrvLastNight" | "restingHeartRate") =>
  rows.flatMap((r) => (r[key] == null ? [] : [r[key] as number]))

/**
 * Combines several weak signals instead of trusting HRV alone (Nuuttila 2022; Düking 2021 found
 * little benefit from HRV by itself): one bad signal = moderate, two or more = low.
 * `rows` = last 60 days ascending; today's resting HR still changes, so yesterday's is used.
 */
export function assessReadiness(
  rows: DailyWellness[],
  date: string,
  tsb: number | null
): Readiness {
  const signals: ReadinessSignal[] = []
  const today = rows.find((r) => r.date === date)
  const past = rows.filter((r) => r.date < date)

  const hrvNormal = normalRange(values(past, "hrvLastNight"))
  if (today?.hrvLastNight != null && hrvNormal)
    signals.push({ key: "hrv", ok: today.hrvLastNight >= hrvNormal.low, value: today.hrvLastNight })

  const rhr = past.at(-1)?.restingHeartRate
  const rhrNormal = normalRange(values(past.slice(0, -1), "restingHeartRate"))
  if (rhr != null && rhrNormal)
    signals.push({ key: "rhr", ok: rhr <= rhrNormal.high + 1, value: rhr })

  if (today?.sleepSeconds != null) {
    const hours = today.sleepSeconds / 3600
    const ok = hours >= 6 && (today.sleepScore == null || today.sleepScore >= 60)
    signals.push({ key: "sleep", ok, value: Math.round(hours * 10) / 10 })
  }
  // Self-reported wellbeing follows training load more closely than most measured values (Saw 2016).
  const feeling = today?.feeling
  if (feeling != null) signals.push({ key: "feeling", ok: feeling < 3, value: feeling })
  // Without any body signal, load alone says nothing about today.
  if (signals.length === 0) return { level: "unknown", signals }
  if (tsb != null) signals.push({ key: "form", ok: tsb > -30, value: tsb })

  if (feeling === 3) return { level: "low", signals }
  const bad = signals.filter((s) => !s.ok).length
  if (bad === 0) return { level: "good", signals }
  return { level: bad === 1 ? "moderate" : "low", signals }
}

const STRAIN: StrainSignal[] = ["rhr", "hrv", "sleep"]

/**
 * Early warning: at least two body signals off on at least two of the last three days. Returns what
 * was off on those days, else nothing. The thresholds are a rule of thumb.
 */
export function assessStrain(rows: DailyWellness[], date: string): StrainSignal[] {
  const badDays = [-2, -1, 0]
    .map((offset) => {
      const { signals } = assessReadiness(rows, shiftDate(date, offset), null)
      return STRAIN.filter((key) => signals.some((s) => s.key === key && !s.ok))
    })
    .filter((bad) => bad.length >= 2)
  return badDays.length >= 2 ? STRAIN.filter((key) => badDays.some((bad) => bad.includes(key))) : []
}
