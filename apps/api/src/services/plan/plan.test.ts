import { describe, expect, it, vi } from "vitest"

vi.mock("../../env.js", () => ({ env: {} }))
const { eventHours } = await import("./plan.js")

const none = {} as Parameters<typeof eventHours>[1]
const ride = { name: "R", sport: "ride" as const, date: "2027-07-24", elevationM: null }

describe("eventHours", () => {
  it("uses the fixed time of a 24-hour race and estimates the others", () => {
    expect(eventHours({ ...ride, distanceKm: null, durationHours: 24 }, none)).toBe(24)
    expect(eventHours({ ...ride, distanceKm: 140 }, none)).toBe(5)
  })
})
