import { describe, expect, it } from "vitest"
import type { EngineEvent } from "./engine.js"
import { goalLevels, levelOf, targetFitness } from "./level.js"

const event = (date: string, hours: number): EngineEvent => ({
  name: "R",
  sport: "ride",
  date,
  distanceKm: null,
  elevationM: null,
  hours,
})

describe("levels", () => {
  it("stay between 0 and 50 and are proportional to fitness", () => {
    expect([0, 31, 62, 500].map(levelOf)).toEqual([0, 10, 20, 50])
  })
  it("ask for more the longer the event and the higher the ambition", () => {
    expect(targetFitness(8, "recreational")).toBeGreaterThan(targetFitness(5, "recreational"))
    expect(targetFitness(5, "competitive")).toBeGreaterThan(targetFitness(5, "recreational"))
  })
  it("take what the plan leads to from the weeks before each event", () => {
    const weeks = [
      { start: "2027-01-04", fitness: 33 },
      { start: "2027-02-01", fitness: 44 },
      { start: "2027-02-08", fitness: 40 },
      { start: "2027-06-07", fitness: 66 },
    ]
    const events = [event("2027-01-02", 5), event("2027-02-14", 5), event("2027-06-13", 8)]
    const levels = goalLevels(events, "recreational", weeks, "2027-01-05", 30)
    expect(levels.map((e) => e.expectedLevel)).toEqual([null, 14.2, 21.3])
    expect(levels[1]).toMatchObject({ targetLevel: 16.5, targetHours: 6.5 })
  })
  it("starts from today's fitness when the event is close", () => {
    const weeks = [{ start: "2027-01-04", fitness: 30 }]
    const [e] = goalLevels([event("2027-01-10", 2)], "recreational", weeks, "2027-01-05", 44)
    expect(e.expectedLevel).toBe(14.2)
  })
})
