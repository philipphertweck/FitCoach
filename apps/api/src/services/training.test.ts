import { describe, expect, it } from "vitest"
import type { DailyWellness, PlannedWorkout, TrainingPlan, UserProfile } from "../db/schema.js"
import {
  efficiency,
  intensityDistribution,
  powerCurve,
  racePredictions,
  weeklyVolume,
} from "./analysis.js"
import {
  type Athlete,
  POWER_SECONDS,
  type Session,
  type Thresholds,
  deriveThresholds,
  estimateFtp,
  riegel,
  shiftDate,
} from "./athlete.js"
import {
  engineInput,
  eventHours,
  feedbackFactor,
  isNow,
  runCapMinutes,
  wasHard,
} from "./plan/plan.js"
import { buildSteps, stepsLoad, totalMinutes, withTargets } from "./plan/workouts.js"
import { assessReadiness, assessStrain } from "./readiness.js"
import { loadSeries, sessionLoad } from "./training-load.js"

const session = (o: Partial<Session> = {}): Session => ({
  id: "s",
  date: "2027-01-05",
  sport: "run",
  name: null,
  seconds: 3600,
  meters: 12_000,
  heartRate: null,
  maxHeartRate: null,
  rpe: null,
  avgPower: null,
  normPower: null,
  hrZones: null,
  power: POWER_SECONDS.map(() => null),
  ...o,
})
const est = (value: number) => ({ value, source: "estimated" as const })
const t: Thresholds = {
  maxHeartRate: est(190),
  restingHeartRate: 50,
  thresholdHeartRate: est(170),
  ftp: est(250),
  runPace: est(300),
  swimPace: est(120),
}
const none: Thresholds = {
  maxHeartRate: null,
  restingHeartRate: 60,
  thresholdHeartRate: null,
  ftp: null,
  runPace: null,
  swimPace: null,
}

describe("deriveThresholds", () => {
  it("prefers profile values", () => {
    const r = deriveThresholds([], { maxHeartRate: 188, ftpWatts: 240 } as UserProfile, 48)
    expect(r.maxHeartRate).toEqual({ value: 188, source: "profile" })
    expect(r.ftp).toEqual({ value: 240, source: "profile" })
    expect(r.thresholdHeartRate).toEqual({ value: 167, source: "estimated" })
    expect(r.restingHeartRate).toBe(48)
  })
  it("estimates from the best efforts and ignores sensor errors", () => {
    const power = POWER_SECONDS.map((s) => (s === 1200 ? 260 : null))
    const r = deriveThresholds(
      [
        session({ meters: 12_000, seconds: 3600, maxHeartRate: 185 }),
        session({ meters: 40_000, seconds: 3600, maxHeartRate: 240 }),
        session({ sport: "ride", power }),
        session({ sport: "swim", meters: 1500, seconds: 1800 }),
      ],
      null,
      null
    )
    expect(r.maxHeartRate?.value).toBe(185)
    expect(r.runPace?.value).toBe(300)
    expect(r.ftp?.value).toBe(247)
    expect(r.swimPace?.value).toBe(120)
  })
  it("takes the best hour as FTP when it beats 95 % of the best 20 minutes", () => {
    const ride = (date: string, p20: number, p60: number | null) =>
      session({ sport: "ride", date, power: [...Array(6).fill(null), p20, null, p60] })
    const rides = [ride("2027-01-02", 240, null), ride("2027-01-05", 250, 245)]
    expect(estimateFtp(rides, heart)).toEqual({ watts: 245, date: "2027-01-05", rides: 0 })
    expect(estimateFtp([], heart)).toBeNull()
  })

  // Threshold 170, resting 50: a reserve of 120 beats, so 140 bpm is 75 % of it.
  const heart = { restingHeartRate: 50, thresholdHeartRate: est(170) }
  const steady = (o: Partial<Session> = {}) =>
    session({ sport: "ride", heartRate: 140, avgPower: 180, normPower: 184, ...o })

  it("projects FTP from the median of steady rides", () => {
    const rides = [steady(), steady({ avgPower: 186, normPower: 190 }), steady({ avgPower: 174 })]
    expect(estimateFtp(rides, heart)).toEqual({ watts: 240, date: "2027-01-05", rides: 3 })
    expect(deriveThresholds(rides, { thresholdHeartRate: 170 } as UserProfile, 50).ftp).toEqual(
      est(240)
    )
  })
  it("needs three rides that are steady, long and not too easy", () => {
    const two = [steady(), steady()]
    for (const other of [
      steady({ normPower: 220 }),
      steady({ seconds: 1800 }),
      steady({ heartRate: 120 }),
      steady({ heartRate: null }),
      steady({ sport: "run" }),
    ])
      expect(estimateFtp([...two, other], heart)).toBeNull()
    expect(estimateFtp([...two, steady()], { ...heart, thresholdHeartRate: null })).toBeNull()
  })
  it("prefers a real effort that beats the projection", () => {
    const test = steady({ power: POWER_SECONDS.map((s) => (s === 1200 ? 280 : null)) })
    expect(estimateFtp([steady(), steady(), test], heart)).toMatchObject({ watts: 266, rides: 0 })
  })
  it("returns null without data", () => {
    expect(deriveThresholds([], null, null)).toMatchObject({ ftp: null, runPace: null })
  })
})

describe("sessionLoad", () => {
  it.each([
    ["power", session({ sport: "ride", normPower: 250 })],
    ["heart rate", session({ heartRate: 170 })],
    ["run pace", session()],
    ["swim pace", session({ sport: "swim", meters: 3000 })],
    ["perceived effort", session({ sport: "strength", rpe: 7 })],
  ])("gives 100 for one hour at threshold by %s", (_name, s) => {
    expect(sessionLoad(s, t)).toBeCloseTo(100, 0)
  })
  it("rates easy sessions much lower and falls back to the duration", () => {
    expect(sessionLoad(session({ heartRate: 130 }), t)).toBeLessThan(55)
    expect(sessionLoad(session({ sport: "other" }), none)).toBe(45)
    expect(sessionLoad(session({ seconds: 0 }), t)).toBe(0)
  })
})

describe("loadSeries", () => {
  const athlete: Athlete = {
    sessions: [session({ date: "2027-01-01" })],
    thresholds: t,
    profile: null,
  }
  it("rises with training and decays on rest days", () => {
    const s = loadSeries(athlete, "2027-01-08")
    expect(s).toHaveLength(8)
    expect(s[0]).toMatchObject({ load: 100, atl: 14.3, ctl: 2.4 })
    expect(s[7].atl).toBeLessThan(s[0].atl / 2)
    expect(s[7].tsb).toBeGreaterThan(s[0].tsb)
  })
  it("is empty without sessions", () => {
    expect(loadSeries({ ...athlete, sessions: [] }, "2027-01-08")).toEqual([])
  })
})

describe("assessReadiness", () => {
  const date = "2027-02-01"
  const rows = (today: Partial<DailyWellness>, lastRhr = 50) =>
    Array.from({ length: 40 }, (_, i) => ({
      date: shiftDate(date, i - 39),
      hrvLastNight: 60 + (i % 5),
      restingHeartRate: i === 38 ? lastRhr : 49 + (i % 3),
      sleepSeconds: 27_000,
      sleepScore: 80,
      ...(i === 39 ? today : {}),
    })) as DailyWellness[]
  it("is good, moderate or low with 0, 1 or more bad signals", () => {
    expect(assessReadiness(rows({}), date, -5).level).toBe("good")
    expect(assessReadiness(rows({ hrvLastNight: 30 }), date, -5).level).toBe("moderate")
    expect(assessReadiness(rows({ hrvLastNight: 30 }, 65), date, -5).level).toBe("low")
    expect(assessReadiness(rows({ sleepSeconds: 14_000 }), date, -40).level).toBe("low")
  })
  it("is unknown without body data", () => {
    expect(assessReadiness([], date, -50)).toEqual({ level: "unknown", signals: [] })
  })
  it("trusts the athlete who feels worn out, but not a fresh feeling over bad values", () => {
    expect(assessReadiness(rows({ feeling: 3 }), date, -5).level).toBe("low")
    expect(assessReadiness(rows({ feeling: 1 }), date, -5).level).toBe("good")
    expect(assessReadiness(rows({ feeling: 1, hrvLastNight: 30 }), date, -5).level).toBe("moderate")
  })
})

describe("assessStrain", () => {
  const date = "2027-02-01"
  /** 40 normal days; `bad` changes single days by their offset from today. */
  const rows = (bad: Record<number, Partial<DailyWellness>>) =>
    Array.from({ length: 40 }, (_, i) => ({
      date: shiftDate(date, i - 39),
      hrvLastNight: 60 + (i % 5),
      restingHeartRate: 49 + (i % 3),
      sleepSeconds: 27_000,
      sleepScore: 80,
      ...bad[i - 39],
    })) as DailyWellness[]
  const off = { hrvLastNight: 30, sleepSeconds: 14_000 }

  it("needs two bad signals on two of the last three days", () => {
    expect(assessStrain(rows({}), date)).toEqual([])
    expect(assessStrain(rows({ 0: off }), date)).toEqual([])
    expect(assessStrain(rows({ [-1]: off, 0: off }), date)).toEqual(["hrv", "sleep"])
    expect(assessStrain(rows({ [-2]: off, 0: off }), date)).toEqual(["hrv", "sleep"])
    expect(assessStrain(rows({ [-4]: off, [-3]: off }), date)).toEqual([])
  })
  it("does not warn about one signal alone", () => {
    const hrv = { hrvLastNight: 30 }
    expect(assessStrain(rows({ [-2]: hrv, [-1]: hrv, 0: hrv }), date)).toEqual([])
  })
  it("uses the resting heart rate of the day before, as today's still changes", () => {
    const night = { sleepSeconds: 14_000 }
    const bad = {
      [-2]: { restingHeartRate: 65 },
      [-1]: { ...night, restingHeartRate: 65 },
      0: night,
    }
    expect(assessStrain(rows(bad), date)).toEqual(["rhr", "sleep"])
  })
  it("works before today's night is synced and without any data", () => {
    const open = rows({ [-2]: off, [-1]: off }).filter((r) => r.date !== date)
    expect(assessStrain(open, date)).toEqual(["hrv", "sleep"])
    expect(assessStrain([], date)).toEqual([])
  })
})

describe("workouts", () => {
  it("adds up to the planned time with intervals of at least 4 minutes", () => {
    for (const type of ["tempo", "threshold", "vo2", "race_pace"] as const)
      for (let m = 35; m <= 90; m += 5) {
        const steps = buildSteps({
          type,
          sport: "run",
          minutes: m,
          level: "competitive",
          raceZone: 3,
        })
        expect(totalMinutes(steps)).toBe(m)
        expect(steps.find((s) => s.kind === "work")?.minutes).toBeGreaterThanOrEqual(4)
      }
  })
  it("rates an hour at threshold near 100", () => {
    expect(stepsLoad([{ kind: "steady", minutes: 60, zone: 4 }])).toBe(94)
  })
  it("adds personal targets per sport", () => {
    const step = [{ kind: "steady" as const, minutes: 60, zone: 2 }]
    expect(withTargets(step, "ride", t)[0]).toMatchObject({ power: { low: 140, high: 188 } })
    const run = withTargets(step, "run", t)[0]
    expect(run.pace).toEqual({ low: 341, high: 385 })
    expect(run.heartRate).toEqual({ low: 138, high: 151 })
    expect(withTargets(step, "swim", t)[0].heartRate).toBeUndefined()
    expect(withTargets(step, "run", none)[0]).toEqual(step[0])
  })
})

describe("cadence", () => {
  const hard = (w: object) =>
    buildSteps({
      type: "tempo",
      sport: "ride",
      minutes: 75,
      level: "recreational",
      raceZone: 3,
      ...w,
    })
  it("is given for riding only, low on the climbs of a hilly goal", () => {
    const work = (w: object, sport: "ride" | "run" = "ride") =>
      withTargets(hard({ sport, ...w }), sport, none).find((s) => s.kind === "work")?.cadence
    expect(work({})).toEqual({ low: 85, high: 95 })
    expect(work({ hilly: true })).toEqual({ low: 60, high: 75 })
    expect(work({ hilly: true }, "run")).toBeUndefined()
  })
  it("never leaves a session with a single interval when shorter ones fit twice", () => {
    const steps = hard({ minutes: 55, variant: 1 })
    expect(steps.find((s) => s.kind === "work")).toMatchObject({ minutes: 10, repeat: 2 })
    expect(totalMinutes(steps)).toBe(55)
  })
})

describe("plan inputs", () => {
  it("estimates race duration", () => {
    const event = (sport: "run" | "ride" | "triathlon", distanceKm: number | null) => ({
      name: "R",
      sport,
      date: "2027-06-01",
      distanceKm,
      elevationM: null,
    })
    expect(eventHours(event("run", 12), t)).toBeCloseTo(1, 1)
    expect(eventHours(event("run", 42.2), t)).toBeCloseTo(3.8, 1)
    expect(eventHours(event("ride", 112), none)).toBe(4)
    expect(eventHours(event("triathlon", null), none)).toBe(3)
  })
  it("recognises hard sessions", () => {
    expect(wasHard(session(), 100)).toBe(true)
    expect(wasHard(session(), 50)).toBe(false)
    expect(wasHard(session({ hrZones: [0, 1800, 600, 500, 200] }), 50)).toBe(true)
  })
  it("limits runs to 10 % over the longest of the last 30 days", () => {
    const runs = [
      session({ date: "2027-01-01", meters: 10_000 }),
      session({ date: "2026-11-01", meters: 30_000 }),
    ]
    expect(runCapMinutes(runs, "2027-01-05", t)).toBeCloseTo((11 * 300) / 0.83 / 60, 5)
    expect(runCapMinutes([], "2027-01-05", t)).toBe(30)
  })
  it("turns ratings into at most ±10 % load", () => {
    expect([feedbackFactor([]), feedbackFactor([2]), feedbackFactor([3, 3])]).toEqual([1, 1, 0.9])
    expect(feedbackFactor([1])).toBe(1.1)
  })
  it("only accepts dates around today", () => {
    const today = new Date().toISOString().slice(0, 10)
    expect(isNow(today)).toBe(true)
    expect(isNow(shiftDate(today, 3))).toBe(false)
    expect(isNow(shiftDate(today, -3))).toBe(false)
  })
  it("collects done load and hard days of this week", () => {
    const sessions = [
      session({ date: "2027-01-02", heartRate: 130 }),
      session({ date: "2027-01-04", heartRate: 170 }),
      session({ date: "2027-01-05", heartRate: 130 }),
    ]
    const athlete: Athlete = { sessions, thresholds: t, profile: null }
    const plan = {
      sport: "run",
      goal: "base",
      level: "recreational",
      availability: [60, 60, 60, 60, 60, 60, 60],
      event: null,
      events: [],
      dayChanges: {},
      timeOff: [],
      changes: [],
      startDate: "2027-01-01",
    } as unknown as TrainingPlan
    const input = engineInput({
      plan,
      athlete,
      series: loadSeries(athlete, "2027-01-05"),
      stored: [
        { date: "2027-01-05", sport: "run", type: "endurance", rating: 3 } as PlannedWorkout,
      ],
      readiness: { level: "good", signals: [] },
      strained: false,
      today: "2027-01-05",
    })
    expect(input.hardDates).toEqual(["2027-01-04"])
    expect(input.doneToday).toBe(true)
    expect(input.doneLoad).toBeGreaterThan(120)
    expect(input.doneLoad).toBeLessThan(160)
    expect(input.feedback).toBe(0.9)
  })
})

describe("analysis", () => {
  it("groups hours by Monday week and sport", () => {
    const weeks = weeklyVolume(
      [
        session({ date: "2027-01-04" }),
        session({ date: "2027-01-10", sport: "ride", seconds: 5400 }),
        session({ date: "2027-01-03", sport: "strength" }),
        session({ date: "2026-01-01" }),
      ],
      t,
      "2027-01-10",
      2
    )
    expect(weeks.map((w) => [w.start, w.run, w.ride, w.other])).toEqual([
      ["2026-12-28", 0, 0, 1],
      ["2027-01-04", 1, 1.5, 0],
    ])
  })
  it("splits intensity into three zones that add up to 100", () => {
    const d = intensityDistribution([session({ hrZones: [1000, 7000, 1000, 700, 300] })])
    expect(d).toEqual({ low: 80, moderate: 10, high: 10, hours: 2.8 })
    expect(intensityDistribution([session()])).toBeNull()
  })
  it("takes the best power per duration from rides only", () => {
    const p = (w: number) => POWER_SECONDS.map(() => w)
    const curve = powerCurve([
      session({ sport: "ride", power: p(200) }),
      session({ sport: "ride", power: p(220.4) }),
      session({ sport: "run", power: p(400) }),
    ])
    expect(curve[0]).toEqual({ seconds: 5, watts: 220 })
    expect(powerCurve([])[0].watts).toBeNull()
  })
  it("predicts race times from threshold pace", () => {
    const p = racePredictions(t)
    expect(p.map((x) => x.meters)).toEqual([5000, 10_000, 21_097.5, 42_195])
    expect(p[1].seconds).toBe(Math.round(riegel(3600, 12_000, 10_000)))
    expect(racePredictions(none)).toEqual([])
  })
  it("averages output per heartbeat of steady sessions by month", () => {
    const e = efficiency(
      [
        session({ heartRate: 150 }),
        session({ heartRate: 169 }),
        session({ heartRate: 140, seconds: 600 }),
      ],
      "run",
      t
    )
    expect(e).toEqual([{ month: "2027-01", value: 1.33, sessions: 1 }])
  })
})
