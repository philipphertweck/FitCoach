import type { PlanEvent, PlanSport } from "@fitcoach/shared"
import { describe, expect, it } from "vitest"
import { shiftDate } from "../athlete.js"
import {
  type EngineInput,
  buildPlan as buildDays,
  mondayOf,
  outline,
  taperDays,
  taperShare,
} from "./engine.js"
import { HARD, totalMinutes } from "./workouts.js"

const MONDAY = "2027-01-04"
const race = (date: string, sport: PlanEvent["sport"] = "run"): PlanEvent => ({
  name: "Race",
  sport,
  date,
  distanceKm: 21.1,
  elevationM: null,
})
const input = (over: Partial<EngineInput> = {}): EngineInput => ({
  sport: "run",
  goal: "base",
  level: "recreational",
  availability: [60, 60, 60, 60, 0, 120, 120],
  event: null,
  dayChanges: {},
  startDate: MONDAY,
  today: MONDAY,
  fitness: 40,
  readiness: "good",
  doneLoad: 0,
  doneToday: false,
  trainedDates: [],
  hardDates: [],
  runCap: 90,
  feedback: 1,
  eventHours: 1.8,
  ...over,
})
/** Four weeks, so that the rules are checked beyond the visible week. */
const buildPlan = (i: EngineInput) => buildDays(i, 28)
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
const minutes = (w: { minutes: number }[]) => w.reduce((s, x) => s + x.minutes, 0)

describe("outline", () => {
  it("runs base → build → peak → taper → recovery up to the race", () => {
    const o = outline(input({ goal: "event", event: race("2027-04-25") }), MONDAY)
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
    const o = outline(input({ goal: "event", event: race("2027-01-10") }), MONDAY)
    expect(o.map((w) => w.phase)).toEqual(["taper", "recovery"])
  })
  it("makes every fourth week easier without an event", () => {
    const o = outline(input(), shiftDate(MONDAY, 49))
    expect(o.filter((w) => w.recovery).map((w) => w.index)).toEqual([3, 7])
  })
})

describe("limits", () => {
  it("never loops over far-away dates", () => {
    const { weeks } = buildPlan(input({ goal: "event", event: race("9999-12-31") }))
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
    const event = race("2027-02-21", "ride")
    const { workouts } = buildPlan(
      input({ sport: "ride", goal: "event", event, eventHours: 5, today: "2027-02-01" })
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
      input({ goal: "event", event: race("2027-01-24"), today: "2027-01-11" })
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
        event,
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
