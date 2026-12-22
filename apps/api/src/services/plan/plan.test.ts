import { describe, expect, it, vi } from "vitest"

vi.mock("../../env.js", () => ({ env: {} }))
const { eventHours, planChanges } = await import("./plan.js")

const none = {} as Parameters<typeof eventHours>[1]
const ride = { name: "R", sport: "ride" as const, date: "2027-07-24", elevationM: null }

describe("eventHours", () => {
  it("uses the fixed time of a 24-hour race and estimates the others", () => {
    expect(eventHours({ ...ride, distanceKm: null, durationHours: 24 }, none)).toBe(24)
    expect(eventHours({ ...ride, distanceKm: 140 }, none)).toBe(5)
  })
})

describe("planChanges", () => {
  const w = (date: string, type: "tempo" | "endurance", minutes = 60) =>
    ({ date, sport: "run", type, minutes }) as Parameters<typeof planChanges>[1][number]
  it("lists changed, dropped and added days and ignores equal and new ones", () => {
    const before = [w("2027-01-04", "tempo"), w("2027-01-05", "tempo"), w("2027-01-06", "tempo")]
    const after = [
      w("2027-01-04", "tempo"),
      w("2027-01-05", "endurance", 45),
      w("2027-01-07", "tempo"),
      w("2027-01-11", "tempo"),
    ]
    const tempo = { sport: "run", type: "tempo", minutes: 60 }
    expect(planChanges(before, after, "2027-01-04", "2027-01-11")).toEqual([
      {
        date: "2027-01-05",
        before: tempo,
        after: { sport: "run", type: "endurance", minutes: 45 },
      },
      { date: "2027-01-06", before: tempo, after: null },
      { date: "2027-01-07", before: null, after: tempo },
    ])
  })
})
