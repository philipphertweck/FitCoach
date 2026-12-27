import type { PlanEvent, PlanSport } from "@fitcoach/shared"
import { describe, expect, it } from "vitest"
import { shiftDate } from "../athlete.js"
import {
  type EngineEvent,
  type EngineInput,
  buildPlan as buildDays,
  mondayOf,
  outline,
  taperDays,
  taperShare,
} from "./engine.js"
import { HARD, totalMinutes } from "./workouts.js"

const MONDAY = "2027-01-04"
const race = (date: string, sport: PlanEvent["sport"] = "run", hours = 1.8): EngineEvent => ({
  name: "Race",
  sport,
  date,
  distanceKm: 21.1,
  elevationM: null,
  hours,
})
const input = (over: Partial<EngineInput> = {}): EngineInput => ({
  sport: "run",
  goal: "base",
  level: "recreational",
  availability: [60, 60, 60, 60, 0, 120, 120],
  events: [],
  dayChanges: {},
  timeOff: [],
  startDate: MONDAY,
  today: MONDAY,
  fitness: 40,
  readiness: "good",
  strained: false,
  doneLoad: 0,
  doneToday: false,
  trainedDates: [],
  hardDates: [],
  runCap: 90,
  feedback: 1,
  ...over,
})
/** Four weeks, so that the rules are checked beyond the visible week. */
const buildPlan = (i: EngineInput) => buildDays(i, 28)
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
const minutes = (w: { minutes: number }[]) => w.reduce((s, x) => s + x.minutes, 0)

describe("outline", () => {
  it("runs base → build → peak → taper → recovery up to the race", () => {
    const o = outline(input({ goal: "event", events: [race("2027-04-25")] }), MONDAY)
    expect([...new Set(o.map((w) => w.phase))]).toEqual([
      "base",
      "build",
      "peak",
      "taper",
      "recovery",
    ])
    expect(o.filter((w) => w.phase === "peak")).toHaveLength(2)
    expect(o.find((w) => w.start === mondayOf("2027-04-25"))?.phase).toBe("taper")
    expect(o.at(-1)?.phase).toBe("recovery")
  })
  it("goes straight into the taper when the race is a week away", () => {
    const o = outline(input({ goal: "event", events: [race("2027-01-10")] }), MONDAY)
    expect(o.map((w) => w.phase)).toEqual(["taper", "recovery"])
  })
  it("makes every fourth week easier without an event", () => {
    const o = outline(input(), shiftDate(MONDAY, 49))
    expect(o.filter((w) => w.recovery).map((w) => w.index)).toEqual([3, 7])
  })
})

describe("several events", () => {
  const season = [
    race("2027-04-17", "ride", 5),
    race("2027-04-24", "ride", 8),
    race("2027-07-24", "ride", 24),
    race("2027-10-03", "run", 1.8),
  ]
  const at = (today: string) =>
    input({ sport: "run_ride", goal: "event", events: season, today, fitness: 45 })
  const phases = outline(at(MONDAY), MONDAY)
  const phase = (date: string) => phases.find((w) => w.start === mondayOf(date))?.phase

  it("prepares, races and recovers one after the other without gaps", () => {
    phases.forEach((w, i) => expect(w.start).toBe(shiftDate(MONDAY, 7 * i)))
    for (const e of season) expect(phase(e.date)).toBe("taper")
    expect(phase("2027-04-28")).toBe("recovery")
    expect(phase("2027-06-01")).toBe("build")
    expect(phase("2027-07-28")).toBe("recovery")
    expect(phases.at(-1)?.phase).toBe("recovery")
  })
  it("keeps every event on its day and nothing hard right before one", () => {
    for (const e of season) {
      const { workouts } = buildPlan(at(shiftDate(e.date, -10)))
      expect(workouts.find((w) => w.date === e.date)).toMatchObject({ type: "event" })
      const close = workouts.filter((w) => w.date < e.date && days(w.date, e.date) < 3)
      expect(close.every((w) => !HARD.has(w.type))).toBe(true)
    }
  })
  it("trains the sport of the next event first", () => {
    const longSport = (today: string) =>
      new Set(buildPlan(at(today)).workouts.flatMap((w) => (w.type === "long" ? [w.sport] : [])))
    expect(longSport("2027-02-01")).toEqual(new Set(["ride"]))
    expect(longSport("2027-08-23")).toEqual(new Set(["run"]))
  })
  it("handles two events in one week", () => {
    const events = [race("2027-02-20"), race("2027-02-21")]
    const { workouts } = buildPlan(input({ goal: "event", events, today: "2027-02-15" }))
    expect(workouts.filter((w) => w.type === "event")).toHaveLength(2)
  })
  it("does not raise the plan after a 24-hour race", () => {
    const { weeks } = buildPlan(at("2027-07-19"))
    expect(weeks[0].load).toBeGreaterThan(500)
    expect(weeks[0].fitness).toBeLessThanOrEqual(46)
    expect(weeks[0].minutes).toBeLessThan(24 * 60)
  })
})

describe("limits", () => {
  it("never loops over far-away dates", () => {
    const { weeks } = buildPlan(input({ goal: "event", events: [race("9999-12-31")] }))
    expect(weeks.length).toBeLessThanOrEqual(120)
  })
})

describe("taper", () => {
  it.each([1, 2, 5])("cuts 41–60 %% of volume for a %i h race", (hours) => {
    const n = taperDays(hours)
    const mean =
      Array.from({ length: n }, (_, i) => taperShare(i + 1, n)).reduce((a, b) => a + b, 0) / n
    expect(n).toBeGreaterThanOrEqual(8)
    expect(n).toBeLessThanOrEqual(14)
    expect(1 - mean).toBeGreaterThanOrEqual(0.41)
    expect(1 - mean).toBeLessThanOrEqual(0.6)
  })
  it("cuts minutes but keeps an intense session", () => {
    const event = race("2027-02-21", "ride", 5)
    const { workouts } = buildPlan(
      input({ sport: "ride", goal: "event", events: [event], today: "2027-02-01" })
    )
    const week = (from: string) =>
      workouts.filter((w) => w.date >= from && w.date < shiftDate(from, 7) && w.type !== "event")
    expect(minutes(week("2027-02-08"))).toBeLessThan(minutes(week("2027-02-01")) * 0.85)
    expect(minutes(week("2027-02-15"))).toBeLessThan(minutes(week("2027-02-01")) * 0.5)
    expect(week("2027-02-08")).toHaveLength(week("2027-02-01").length)
    expect(week("2027-02-08").some((w) => HARD.has(w.type))).toBe(true)
  })
  it("ends with the race and a free day before it", () => {
    const { workouts } = buildPlan(
      input({ goal: "event", events: [race("2027-01-24")], today: "2027-01-11" })
    )
    expect(workouts.find((w) => w.date === "2027-01-24")?.type).toBe("event")
    expect(workouts.some((w) => w.date === "2027-01-23")).toBe(false)
  })
})

describe("buildPlan", () => {
  const sports: PlanSport[] = ["run", "ride", "run_ride", "triathlon"]
  it.each(sports)("%s: keeps every rule for 28 days", (sport) => {
    for (const level of ["recreational", "competitive"] as const)
      for (const goal of ["base", "faster", "comeback", "maintain"] as const)
        for (const fitness of [0, 25, 60, 110]) {
          const i = input({ sport, level, goal, fitness })
          const { workouts, weeks } = buildPlan(i)
          expect(workouts.length).toBeGreaterThan(4)
          expect(weeks).toHaveLength(8)
          const hard = workouts.filter((w) => HARD.has(w.type)).map((w) => w.date)
          hard.forEach((d, n) => n > 0 && expect(days(hard[n - 1], d)).toBeGreaterThanOrEqual(2))
          for (const w of workouts) {
            const day = (new Date(w.date).getUTCDay() + 6) % 7
            expect(w.minutes).toBeLessThanOrEqual(i.availability[day])
            expect(totalMinutes(w.steps)).toBe(w.minutes)
            expect(w.steps.every((s) => s.minutes > 0)).toBe(true)
          }
          expect(new Set(workouts.map((w) => w.date)).size).toBe(workouts.length)
        }
  })
  it("is deterministic", () => {
    expect(buildPlan(input())).toEqual(buildPlan(input()))
  })
  it("never plans a run longer than the single-run limit", () => {
    const { workouts } = buildPlan(input({ runCap: 40, fitness: 80 }))
    const first = workouts.filter((w) => w.date < shiftDate(MONDAY, 7))
    expect(Math.max(...first.map((w) => w.minutes))).toBeLessThanOrEqual(40)
    expect(first.some((w) => w.reason === "run_cap")).toBe(true)
  })
  it("turns today's session into an easy one when readiness is low", () => {
    const { workouts } = buildPlan(input({ readiness: "low", fitness: 60 }))
    expect(workouts[0]).toMatchObject({ date: MONDAY, type: "recovery", reason: "low_readiness" })
  })
  it("respects changed days", () => {
    const { workouts } = buildPlan(
      input({
        dayChanges: {
          "2027-01-09": { minutes: 0, easy: false },
          "2027-01-08": { minutes: 45, easy: true },
        },
      })
    )
    expect(workouts.some((w) => w.date === "2027-01-09")).toBe(false)
    expect(workouts.find((w) => w.date === "2027-01-08")).toMatchObject({
      type: "recovery",
      reason: "day_changed",
    })
  })
  it("fixes workouts for the next seven days only", () => {
    const { workouts, weeks } = buildDays(input({ today: "2027-01-07" }))
    expect(workouts.length).toBeGreaterThan(2)
    expect(workouts.every((w) => w.date >= "2027-01-07" && w.date < "2027-01-14")).toBe(true)
    expect(weeks).toHaveLength(8)
  })

  const open = { fitness: 16, availability: Array(7).fill(90) }
  const thisWeek = (over: Partial<EngineInput>) =>
    buildPlan(input({ ...open, ...over })).workouts.filter((w) => w.date < "2027-01-11")
  const dates = (w: { date: string }[]) => w.map((x) => x.date)

  it("keeps the week as planned while training goes to plan", () => {
    const full = thisWeek({})
    for (let i = 1; i < 7; i++) {
      const today = shiftDate(MONDAY, i)
      const trainedDates = dates(full).filter((d) => d < today)
      expect(dates(thisWeek({ today, trainedDates }))).toEqual(
        dates(full).filter((d) => d >= today)
      )
    }
  })
  it("plans the rest of the week anew after a missed day, without longer sessions", () => {
    const full = thisWeek({})
    const [first] = dates(full)
    const after = thisWeek({ today: shiftDate(first, 1) })
    expect(after).toHaveLength(full.length)
    expect(dates(after)).not.toEqual(dates(full).slice(1))
    expect(Math.max(...after.map((w) => w.minutes))).toBeLessThanOrEqual(
      Math.max(...full.map((w) => w.minutes))
    )
  })
  it("plans around a day without time", () => {
    const full = thisWeek({})
    const day = dates(full)[1]
    const after = thisWeek({ dayChanges: { [day]: { minutes: 0, easy: false } } })
    expect(dates(after)).not.toContain(day)
    expect(after).toHaveLength(full.length)
  })
  it("composes the remaining days from what was really trained", () => {
    const at = { today: "2027-01-07", fitness: 60 }
    const types = (over: Partial<EngineInput>) => thisWeek({ ...at, ...over }).map((w) => w.type)
    const hard = (t: string[]) => t.filter((x) => x === "tempo").length
    expect(hard(types({}))).toBe(1)
    const trained = { trainedDates: ["2027-01-05"], hardDates: ["2027-01-05"] }
    expect(hard(types(trained))).toBe(0)
  })
  it("never plans more than six days in a row, also across weeks", () => {
    for (const fitness of [16, 40, 90])
      for (let i = 0; i < 7; i++) {
        const today = shiftDate(MONDAY, i)
        const planned = new Set(dates(buildPlan(input({ ...open, fitness, today })).workouts))
        for (const d of planned)
          expect(
            Array.from({ length: 7 }, (_, n) => shiftDate(d, n)).every((x) => planned.has(x))
          ).toBe(false)
      }
    const trainedDates = [0, 1, 2, 3, 4, 5].map((n) => shiftDate(MONDAY, n))
    const next = buildPlan(input({ ...open, fitness: 90, today: "2027-01-10", trainedDates }))
    expect(dates(next.workouts)).not.toContain("2027-01-10")
  })
  it("does not cram a missed week into its last days", () => {
    const full = thisWeek({})
    const late = thisWeek({ today: "2027-01-08" })
    expect(late.length).toBeLessThan(full.length)
    expect(minutes(late)).toBeLessThan(minutes(full))
  })
  it("shortens the rest of the week after doing more than planned", () => {
    const at = { fitness: 60, today: "2027-01-07" }
    const week = (doneLoad: number) =>
      minutes(buildPlan(input({ ...at, doneLoad })).workouts.filter((w) => w.date < "2027-01-11"))
    expect(week(450)).toBeLessThan(week(100))
  })
  it("leaves today alone once it is done", () => {
    const { workouts } = buildPlan(input({ doneToday: true }))
    expect(workouts.every((w) => w.date > MONDAY)).toBe(true)
  })
  it("uses the time an unfit rider has, step by step", () => {
    const i = input({ sport: "ride", fitness: 20, availability: [0, 90, 0, 90, 0, 180, 120] })
    const { weeks } = buildPlan(i)
    expect(weeks[0].minutes).toBeGreaterThan(240)
    expect(weeks[0].fitness - i.fitness).toBeLessThan(3.5)
  })
  describe("a rider with little fitness and much time", () => {
    const rider = (over: Partial<EngineInput> = {}) =>
      input({
        sport: "ride",
        level: "competitive",
        fitness: 19,
        availability: [120, 120, 120, 120, 120, 180, 240],
        ...over,
      })
    const firstWeek = (i: EngineInput) => buildPlan(i).workouts.filter((w) => w.date < "2027-01-11")

    it("gets few long rides instead of many short ones", () => {
      const rides = firstWeek(rider())
      expect(rides.length).toBeLessThanOrEqual(4)
      expect(Math.min(...rides.map((w) => w.minutes))).toBeGreaterThanOrEqual(60)
      expect(Math.max(...rides.map((w) => w.minutes))).toBeGreaterThanOrEqual(120)
    })
    it("keeps rides long for the whole build-up and most of them easy", () => {
      const i = rider({ goal: "event", events: [race("2027-04-17", "ride", 5)] })
      const all = buildDays(i, 90).workouts
      for (let start = MONDAY; start < "2027-03-29"; start = shiftDate(start, 7)) {
        const rides = all.filter((w) => w.date >= start && w.date < shiftDate(start, 7))
        expect(minutes(rides) / rides.length).toBeGreaterThanOrEqual(75)
        expect(rides.filter((w) => HARD.has(w.type)).length).toBeLessThanOrEqual(rides.length / 2)
      }
    })
    it("drops a ride rather than shorten all of them after a big start of the week", () => {
      for (const doneLoad of [80, 120, 160, 200, 300]) {
        const trainedDates = ["2027-01-05"]
        const rides = firstWeek(rider({ today: "2027-01-06", doneLoad, trainedDates }))
        const easy = rides.filter((w) => w.type === "endurance")
        expect(easy.every((w) => w.minutes >= 45)).toBe(true)
      }
    })
    it("still trains often when every day is short", () => {
      const often = firstWeek(rider({ availability: Array(7).fill(45) }))
      expect(often.length).toBeGreaterThan(4)
    })
  })
  it("changes interval lengths from week to week", () => {
    const i = input({ sport: "ride", goal: "faster", fitness: 60, today: "2027-02-01" })
    const work = buildPlan(i).workouts.flatMap((w) =>
      w.steps.filter((s) => s.kind === "work").map((s) => `${w.type} ${s.minutes}`)
    )
    expect(new Set(work).size).toBeGreaterThan(2)
  })
  it("raises load gradually", () => {
    const { weeks } = buildPlan(
      input({ sport: "ride", fitness: 45, availability: Array(7).fill(180) })
    )
    expect(weeks[0].load).toBeGreaterThan(45 * 7 * 0.95)
    for (let i = 1; i < 3; i++) expect(weeks[i].load).toBeLessThan(weeks[i - 1].load * 1.15)
    expect(weeks[3].load).toBeLessThan(weeks[2].load * 0.8)
  })
  it("plans all three sports and brick sessions for a triathlon", () => {
    const event = race("2027-03-28", "triathlon")
    const { workouts } = buildPlan(
      input({
        sport: "triathlon",
        goal: "event",
        events: [event],
        today: "2027-02-15",
        availability: [60, 60, 60, 60, 60, 180, 90],
        fitness: 60,
      })
    )
    expect(new Set(workouts.map((w) => w.sport))).toEqual(
      new Set(["run", "ride", "swim", "triathlon"])
    )
    expect(workouts.some((w) => w.type === "brick")).toBe(true)
  })
})

describe("time off", () => {
  const holiday = { from: "2027-01-06", to: "2027-01-10", kind: "holiday" as const }
  const week = (from: string, i: EngineInput) =>
    buildPlan(i).workouts.filter((w) => w.date >= from && w.date < shiftDate(from, 7))

  it("keeps the days free and does not stretch the others", () => {
    const usual = week(MONDAY, input())
    const off = week(MONDAY, input({ timeOff: [holiday] }))
    expect(off.map((w) => w.date).every((d) => d < holiday.from)).toBe(true)
    expect(off.length).toBeGreaterThan(0)
    expect(Math.max(...off.map((w) => w.minutes))).toBeLessThanOrEqual(
      Math.max(...usual.map((w) => w.minutes))
    )
  })
  it("lets the athlete open a single day of a holiday", () => {
    const dayChanges = { "2027-01-07": { minutes: 60, easy: false } }
    const dates = week(MONDAY, input({ timeOff: [holiday], dayChanges })).map((w) => w.date)
    expect(dates).toContain("2027-01-07")
    expect(dates).not.toContain("2027-01-09")
  })
  it("returns with easy days after an illness, without longer sessions afterwards", () => {
    const sick = { from: MONDAY, to: "2027-01-06", kind: "sick" as const }
    const plan = week(MONDAY, input({ timeOff: [sick] }))
    const easing = plan.filter((w) => w.date <= "2027-01-09")
    expect(easing.length).toBeGreaterThan(0)
    expect(easing.every((w) => w.type === "recovery" && w.reason === "easing_in")).toBe(true)
    const longest = Math.max(...week(MONDAY, input()).map((w) => w.minutes))
    expect(Math.max(...plan.map((w) => w.minutes))).toBeLessThanOrEqual(longest)
  })
  it("eases in after a long holiday but not after a short one", () => {
    const resume = (to: string) =>
      buildPlan(input({ timeOff: [{ ...holiday, to }] })).workouts.filter((w) => w.date > to)
    expect(resume("2027-01-10").some((w) => w.reason === "easing_in")).toBe(false)
    expect(resume("2027-01-17")[0].reason).toBe("easing_in")
  })
  it("survives a whole plan of time off", () => {
    const timeOff = [{ from: MONDAY, to: "2027-03-31", kind: "sick" as const }]
    expect(buildPlan(input({ timeOff })).workouts).toEqual([])
  })
})

describe("chosen workouts", () => {
  const THURSDAY = "2027-01-07"
  const pick = (
    type: "vo2" | "long" | "endurance",
    minutes = 60,
    sport: "run" | "ride" = "run"
  ) => ({
    minutes,
    easy: false,
    pick: { sport, type },
  })
  const on = (date: string, i: EngineInput) => buildPlan(i).workouts.find((w) => w.date === date)

  it("plans the choice, also on a rest day and in another sport", () => {
    const friday = "2027-01-08"
    expect(on(friday, input())).toBeUndefined()
    const dayChanges = { [friday]: pick("endurance", 45, "ride") }
    expect(on(friday, input({ dayChanges }))).toMatchObject({
      sport: "ride",
      type: "endurance",
      reason: "picked",
    })
  })
  it("keeps its own hard days 48 hours away from a chosen one", () => {
    for (const phase of ["base", "faster"] as const) {
      const i = input({
        goal: phase,
        level: "competitive",
        dayChanges: { [THURSDAY]: pick("vo2") },
      })
      expect(on(THURSDAY, i)?.type).toBe("vo2")
      const hard = buildPlan(i).workouts.filter((w) => HARD.has(w.type) && w.date !== THURSDAY)
      expect(hard.every((w) => days(w.date, THURSDAY) >= 2)).toBe(true)
    }
  })
  it("has one long session when the athlete chose another day for it", () => {
    const { workouts } = buildPlan(input({ dayChanges: { [THURSDAY]: pick("long", 120) } }))
    const long = workouts.filter((w) => w.type === "long" && w.date <= "2027-01-10")
    expect(long.map((w) => w.date)).toEqual([THURSDAY])
  })
  it("turns a hard choice easy when recovery is low, time is short or the race is near", () => {
    const today = (o: Partial<EngineInput>, minutes = 60) =>
      on(MONDAY, input({ dayChanges: { [MONDAY]: pick("vo2", minutes) }, ...o }))
    expect(today({})?.type).toBe("vo2")
    expect(today({ readiness: "low" })).toMatchObject({ type: "recovery", reason: "low_readiness" })
    expect(today({}, 30)).toMatchObject({ type: "endurance", reason: "day_changed" })
    expect(today({ goal: "event", events: [race("2027-01-06")] })?.type).toBe("endurance")
  })
})

describe("early warning", () => {
  const pick = {
    minutes: 60,
    easy: false,
    pick: { sport: "run" as const, type: "threshold" as const },
  }
  const TUESDAY = shiftDate(MONDAY, 1)

  it("keeps today and tomorrow free of hard and long sessions", () => {
    for (let i = 0; i < 7; i++) {
      const today = shiftDate(MONDAY, i)
      const { workouts } = buildPlan(input({ today, strained: true, fitness: 60 }))
      const near = workouts.filter((w) => w.date <= shiftDate(today, 1))
      for (const w of near) {
        expect(HARD.has(w.type) || w.type === "long").toBe(false)
        expect(w.reason).toBe("strained")
      }
      expect(workouts.some((w) => HARD.has(w.type))).toBe(true)
    }
  })
  it("softens hard sessions the athlete picked", () => {
    const { workouts } = buildPlan(
      input({ strained: true, dayChanges: { [MONDAY]: pick, [TUESDAY]: pick } })
    )
    for (const date of [MONDAY, TUESDAY])
      expect(workouts.find((w) => w.date === date)).toMatchObject({
        type: "endurance",
        reason: "strained",
      })
  })
  it("leaves a race alone", () => {
    const events = [race(TUESDAY)]
    const { workouts } = buildPlan(input({ goal: "event", events, strained: true }))
    expect(workouts.find((w) => w.date === TUESDAY)?.type).toBe("event")
  })
})
