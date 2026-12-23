import type { DB } from "../db/index.js"
import { type Athlete, type Session, type Thresholds, loadAthlete, shiftDate } from "./athlete.js"

export type TrainingLoadResult = { atl: number; ctl: number; tsb: number }
export type LoadDay = TrainingLoadResult & { date: string; load: number }

// Load per hour when nothing but the duration is known (easy session).
const DEFAULT_HOURLY = 45

/** Banister TRIMP weight per minute at a fraction of heart-rate reserve. */
const trimp = (reserve: number, female: boolean) =>
  female ? reserve * 0.86 * Math.exp(1.67 * reserve) : reserve * 0.64 * Math.exp(1.92 * reserve)

/**
 * Load of one session on one scale for all sports: 100 = one hour at threshold.
 * Best available signal wins: power, heart rate, pace, perceived effort, duration.
 */
export function sessionLoad(s: Session, t: Thresholds, female = false): number {
  const hours = s.seconds / 3600
  if (hours <= 0) return 0
  if (s.sport === "ride" && s.normPower && t.ftp)
    return hours * Math.min(1.3, s.normPower / t.ftp.value) ** 2 * 100
  if (s.heartRate && t.maxHeartRate && t.thresholdHeartRate) {
    const range = t.maxHeartRate.value - t.restingHeartRate
    const reserve = (hr: number) => Math.min(1, Math.max(0, (hr - t.restingHeartRate) / range))
    const atThreshold = trimp(reserve(t.thresholdHeartRate.value), female)
    if (range > 0 && atThreshold > 0)
      return ((hours * trimp(reserve(s.heartRate), female)) / atThreshold) * 100
  }
  const speedShare = (pace: number, unit: number) =>
    s.meters > 0 ? Math.min(1.3, pace / (s.seconds / (s.meters / unit))) : null
  const run = s.sport === "run" && t.runPace ? speedShare(t.runPace.value, 1000) : null
  if (run) return hours * run ** 2 * 100
  const swim = s.sport === "swim" && t.swimPace ? speedShare(t.swimPace.value, 100) : null
  if (swim) return hours * swim ** 3 * 100
  // Session RPE: 7/10 for an hour is about threshold.
  if (s.rpe) return hours * (s.rpe / 7) * 100
  return hours * DEFAULT_HOURLY
}

const round = (n: number) => Math.round(n * 10) / 10

/** Daily load, fatigue (7-day) and fitness (42-day) from the first session to `date`. */
export function loadSeries(athlete: Athlete, date: string): LoadDay[] {
  const female = athlete.profile?.sex === "female"
  const daily = new Map<string, number>()
  for (const s of athlete.sessions)
    daily.set(s.date, (daily.get(s.date) ?? 0) + sessionLoad(s, athlete.thresholds, female))
  const first = athlete.sessions[0]?.date
  if (!first) return []
  const out: LoadDay[] = []
  let atl = 0
  let ctl = 0
  for (let d = first; d <= date; d = shiftDate(d, 1)) {
    const load = daily.get(d) ?? 0
    atl += (load - atl) / 7
    ctl += (load - ctl) / 42
    out.push({
      date: d,
      load: Math.round(load),
      atl: round(atl),
      ctl: round(ctl),
      tsb: round(ctl - atl),
    })
  }
  return out
}

const NONE: TrainingLoadResult = { atl: 0, ctl: 0, tsb: 0 }

export async function loadTrainingLoad(
  db: DB,
  userId: string,
  date: string
): Promise<TrainingLoadResult> {
  const last = loadSeries(await loadAthlete(db, userId, date), date).at(-1)
  return last ? { atl: last.atl, ctl: last.ctl, tsb: last.tsb } : NONE
}
