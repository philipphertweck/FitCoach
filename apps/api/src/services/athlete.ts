import { and, desc, eq, gte, lt, sql } from "drizzle-orm"
import type { DB } from "../db/index.js"
import { type UserProfile, activities, dailyWellness, userProfiles } from "../db/schema.js"

const DAY = 86_400_000
export const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

// Numbers Garmin sends in the activity list; read straight from the stored payload so existing
// rows work without a re-import. Only these numbers leave this file, never rawData itself.
const raw = (key: string) =>
  sql<number | null>`(${activities.rawData}->>${key}::text)::double precision`.mapWith((v) =>
    v == null ? null : Number(v)
  )

export const POWER_SECONDS = [5, 30, 60, 120, 300, 600, 1200, 1800, 3600] as const
const zones = (prefix: string) =>
  [1, 2, 3, 4, 5].map((z) => [`${prefix}${z}`, raw(`${prefix}_${z}`)] as const)

export type Session = {
  id: string
  date: string
  sport: string
  name: string | null
  seconds: number
  meters: number
  heartRate: number | null
  maxHeartRate: number | null
  rpe: number | null
  avgPower: number | null
  normPower: number | null
  /** Seconds in the watch's five heart-rate zones; null without zone data. */
  hrZones: number[] | null
  /** Best average power per POWER_SECONDS entry. */
  power: (number | null)[]
}

/** Sessions of the last `days` days up to and including `date` (UTC days, like the recap), ascending. */
export async function loadSessions(
  db: DB,
  userId: string,
  date: string,
  days: number
): Promise<Session[]> {
  const rows = await db
    .select({
      id: activities.id,
      startDate: activities.startDate,
      sport: activities.sportType,
      name: activities.name,
      seconds: activities.durationSeconds,
      meters: activities.distanceMeters,
      heartRate: activities.averageHeartRate,
      maxHeartRate: activities.maxHeartRate,
      rpe: activities.perceivedExertion,
      avgPower: raw("avgPower"),
      normPower: raw("normPower"),
      ...Object.fromEntries(zones("hrTimeInZone")),
      ...Object.fromEntries(POWER_SECONDS.map((s) => [`p${s}`, raw(`maxAvgPower_${s}`)])),
    })
    .from(activities)
    .where(
      and(
        eq(activities.userId, userId),
        gte(activities.startDate, new Date(`${shiftDate(date, 1 - days)}T00:00:00Z`)),
        lt(activities.startDate, new Date(`${shiftDate(date, 1)}T00:00:00Z`))
      )
    )
    .orderBy(desc(activities.startDate))
  return rows.reverse().map((r) => {
    const nums = r as unknown as Record<string, number | null>
    const hr = [1, 2, 3, 4, 5].map((z) => nums[`hrTimeInZone${z}`] ?? 0)
    return {
      id: r.id,
      date: r.startDate.toISOString().slice(0, 10),
      sport: r.sport,
      name: r.name,
      seconds: r.seconds ?? 0,
      meters: r.meters ?? 0,
      heartRate: r.heartRate,
      maxHeartRate: r.maxHeartRate,
      rpe: r.rpe,
      avgPower: r.avgPower,
      normPower: r.normPower,
      hrZones: hr.some((s) => s > 0) ? hr : null,
      power: POWER_SECONDS.map((s) => nums[`p${s}`] ?? null),
    }
  })
}

type Value = { value: number; source: "profile" | "estimated" }
export type Thresholds = {
  maxHeartRate: Value | null
  restingHeartRate: number
  /** Heart rate at threshold. */
  thresholdHeartRate: Value | null
  ftp: Value | null
  /** Run threshold pace, s/km. */
  runPace: Value | null
  /** Critical swim speed as pace, s/100 m. */
  swimPace: Value | null
}

const RIEGEL = 1.06
/** Time for `meters` predicted from a known effort (Riegel 1981). */
export const riegel = (seconds: number, meters: number, target: number) =>
  seconds * (target / meters) ** RIEGEL

/** Metres coverable in `target` seconds, inverted from Riegel. */
const metersIn = (seconds: number, meters: number, target: number) =>
  meters * (target / seconds) ** (1 / RIEGEL)

const max = (v: (number | null)[]) => {
  const n = v.filter((x): x is number => x != null && x > 0)
  return n.length ? Math.max(...n) : null
}

/** Estimates look at the efforts of this many days. */
export const THRESHOLD_DAYS = 120

/** Fewer rides than this say too little: a single one is off by 10 % easily. */
const MIN_STEADY_RIDES = 3

/**
 * FTP at threshold heart rate, projected from each steady ride. Power rises about in line with the
 * share of the heart-rate reserve in use (Swain & Leutholtz 1997). Hilly or interval rides are left
 * out because the heart rate lags behind, very easy ones because the projection gets too long.
 */
function ftpFromHeartRate(sessions: Session[], t: HeartRates): FtpEstimate | null {
  if (!t.thresholdHeartRate) return null
  const reserve = t.thresholdHeartRate.value - t.restingHeartRate
  if (reserve <= 0) return null
  const rides = sessions.flatMap((s) => {
    if (s.sport !== "ride" || s.seconds < 2700 || !s.avgPower || !s.normPower || !s.heartRate)
      return []
    const share = (s.heartRate - t.restingHeartRate) / reserve
    if (s.normPower > s.avgPower * 1.1 || share < 0.65) return []
    return [{ watts: s.avgPower / share, date: s.date }]
  })
  const last = rides.at(-1)
  if (!last || rides.length < MIN_STEADY_RIDES) return null
  return {
    watts: Math.round(median(rides.map((r) => r.watts))),
    date: last.date,
    rides: rides.length,
  }
}

/** `rides` = steady rides the estimate is projected from; 0 = best effort, only a lower limit. */
export type FtpEstimate = { watts: number; date: string; rides: number }
type HeartRates = Pick<Thresholds, "restingHeartRate" | "thresholdHeartRate">

/** FTP projected from heart rate, unless a real effort proves more. */
export function estimateFtp(sessions: Session[], t: HeartRates): FtpEstimate | null {
  const shown = bestEffort(sessions)
  const projected = ftpFromHeartRate(sessions, t)
  return projected && projected.watts > (shown?.watts ?? 0) ? projected : shown
}

/** 95 % of the best 20 minutes or a full hour, whichever is higher. */
function bestEffort(sessions: Session[]): FtpEstimate | null {
  let best: FtpEstimate | null = null
  for (const s of sessions) {
    if (s.sport !== "ride") continue
    const p20 = s.power[POWER_SECONDS.indexOf(1200)] ?? 0
    const p60 = s.power[POWER_SECONDS.indexOf(3600)] ?? 0
    const watts = Math.round(Math.max(p20 * 0.95, p60))
    if (watts > (best?.watts ?? 0)) best = { watts, date: s.date, rides: 0 }
  }
  return best
}

/** The athlete's own FTP; null goes back to the estimate. */
export async function saveFtp(db: DB, userId: string, watts: number | null): Promise<void> {
  const set = { ftpWatts: watts, updatedAt: new Date() }
  await db
    .insert(userProfiles)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: userProfiles.userId, set })
}

/**
 * Thresholds from the profile, else estimated from the sessions given. Estimates only see efforts
 * that were actually made, so someone who never went hard is rated too low; the UI says so.
 */
export function deriveThresholds(
  sessions: Session[],
  profile: UserProfile | null,
  restingHeartRate: number | null
): Thresholds {
  const pick = (own: number | null | undefined, estimate: number | null): Value | null => {
    if (own) return { value: own, source: "profile" }
    return estimate ? { value: Math.round(estimate), source: "estimated" } : null
  }
  // Optical sensors spike: ignore readings no adult plausibly reaches.
  const maxHeartRate = pick(
    profile?.maxHeartRate,
    max(sessions.map((s) => (s.maxHeartRate && s.maxHeartRate <= 215 ? s.maxHeartRate : null)))
  )
  // Speeds above world-record level are GPS errors or mislabelled rides.
  const runs = sessions.filter(
    (s) => s.sport === "run" && s.meters >= 3000 && s.seconds >= 600 && s.meters / s.seconds < 6.5
  )
  const hourMeters = max(runs.map((s) => metersIn(s.seconds, s.meters, 3600)))
  const swims = sessions.filter(
    (s) => s.sport === "swim" && s.meters >= 400 && s.seconds >= 240 && s.meters / s.seconds < 2
  )
  const swimMeters = max(swims.map((s) => metersIn(s.seconds, s.meters, 1800)))
  const heart: HeartRates = {
    restingHeartRate: restingHeartRate ?? 60,
    thresholdHeartRate: pick(
      profile?.thresholdHeartRate,
      maxHeartRate && maxHeartRate.value * 0.89
    ),
  }
  return {
    maxHeartRate,
    ...heart,
    ftp: pick(profile?.ftpWatts, estimateFtp(sessions, heart)?.watts ?? null),
    runPace: pick(profile?.thresholdPaceSecondsPerKm, hourMeters && 3_600_000 / hourMeters),
    swimPace: pick(profile?.swimPaceSecondsPer100m, swimMeters && 180_000 / swimMeters),
  }
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]

/** Longest window any caller needs: a full year to show plus a season for CTL to settle. */
const HISTORY = 540

export type Athlete = { sessions: Session[]; thresholds: Thresholds; profile: UserProfile | null }

/** Sessions, thresholds and profile: the shared input of load, analysis and planning. */
export async function loadAthlete(db: DB, userId: string, date: string): Promise<Athlete> {
  const [sessions, [profile], resting] = await Promise.all([
    loadSessions(db, userId, date, HISTORY),
    db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1),
    db
      .select({ value: dailyWellness.restingHeartRate })
      .from(dailyWellness)
      .where(
        and(
          eq(dailyWellness.userId, userId),
          gte(dailyWellness.date, shiftDate(date, -30)),
          lt(dailyWellness.date, date)
        )
      ),
  ])
  const rhr = resting.flatMap((r) => (r.value ? [r.value] : []))
  const from = shiftDate(date, -THRESHOLD_DAYS)
  const recent = sessions.filter((s) => s.date >= from)
  return {
    sessions,
    profile: profile ?? null,
    thresholds: deriveThresholds(recent, profile ?? null, rhr.length ? median(rhr) : null),
  }
}
