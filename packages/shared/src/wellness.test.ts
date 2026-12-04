import { describe, expect, it } from "vitest"
import { PERIOD_DAYS, WellnessMetricSchema, WellnessPeriodSchema } from "./wellness"

describe("wellness schemas", () => {
  it("periods map to 7 / 30 / 90 / 365 days", () =>
    expect(PERIOD_DAYS).toEqual({ "7d": 7, "30d": 30, "90d": 90, "1y": 365 }))
  it("accepts every tile metric", () => {
    for (const m of ["sleep", "hrv", "battery", "stress", "rhr", "respiration", "spo2", "calories"])
      expect(WellnessMetricSchema.parse(m)).toBe(m)
  })
  it("rejects unknown metrics and periods", () => {
    expect(WellnessMetricSchema.safeParse("skinTemp").success).toBe(false)
    expect(WellnessPeriodSchema.safeParse("2y").success).toBe(false)
  })
})
