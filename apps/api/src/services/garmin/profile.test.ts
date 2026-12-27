import { describe, expect, it, vi } from "vitest"
import { GarminError } from "./client.js"
import type { GarminClient } from "./load-client.js"
import { loadGarminProfile, mapGarminProfile } from "./profile.js"

const zones = [
  { sport: "CYCLING", maxHeartRateUsed: 180, lactateThresholdHeartRateUsed: 160 },
  { sport: "DEFAULT", maxHeartRateUsed: 190, lactateThresholdHeartRateUsed: 170 },
]
const weight = {
  dailyWeightSummaries: [
    { summaryDate: "2026-12-01", latestWeight: { weight: 71_000 } },
    { summaryDate: "2026-12-20", latestWeight: { weight: 70_260 } },
    { summaryDate: "2026-12-22", latestWeight: null },
  ],
}
const vo2 = (calendarDate: string, vo2MaxPreciseValue: number) => ({
  calendarDate,
  vo2MaxPreciseValue,
})
const vo2max = [
  { generic: vo2("2026-12-19", 51.2), cycling: vo2("2026-12-19", 49) },
  { generic: null, cycling: vo2("2026-12-21", 50.34) },
]
const none = { weightKg: null, maxHeartRate: null, thresholdHeartRate: null, vo2max: null }

describe("mapGarminProfile", () => {
  it("takes the general zones and the newest weight (grams) and VO2max", () => {
    expect(mapGarminProfile({ zones, weight, vo2max })).toEqual({
      weightKg: 70.3,
      maxHeartRate: 190,
      thresholdHeartRate: 170,
      vo2max: 50.3,
    })
  })
  it("has no values without data or with an unknown shape", () => {
    expect(mapGarminProfile({ zones: null, weight: null, vo2max: null })).toEqual(none)
    expect(mapGarminProfile({ zones: {}, weight: [], vo2max: "x" })).toEqual(none)
  })
  it("drops implausible values but keeps the others", () => {
    const odd = [{ sport: "DEFAULT", maxHeartRateUsed: 190, lactateThresholdHeartRateUsed: 0 }]
    expect(mapGarminProfile({ zones: odd, weight: null, vo2max: null })).toEqual({
      ...none,
      maxHeartRate: 190,
    })
  })
})

describe("loadGarminProfile", () => {
  const client = (get: (path: string) => Promise<unknown>) =>
    ({ get: vi.fn(get) }) as unknown as GarminClient

  it("treats a 404 as no data", async () => {
    const c = client(async (path) => {
      if (path.startsWith("/biometric")) return zones
      throw new GarminError("garmin_unavailable", "x", 404)
    })
    expect(await loadGarminProfile(c, "2026-12-27")).toEqual({
      ...none,
      maxHeartRate: 190,
      thresholdHeartRate: 170,
    })
    expect(c.get).toHaveBeenCalledWith("/weight-service/weight/range/2025-12-28/2026-12-27", {
      includeAll: "true",
    })
  })
  it("passes other errors on", async () => {
    const c = client(async () => {
      throw new GarminError("rate_limited", "x", 429)
    })
    await expect(loadGarminProfile(c, "2026-12-27")).rejects.toMatchObject({ code: "rate_limited" })
  })
})
