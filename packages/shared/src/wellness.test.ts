import { describe, expect, it } from "vitest"
import { GUIDELINES, PERIOD_DAYS, WellnessMetricSchema, WellnessPeriodSchema } from "./wellness"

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

describe("GUIDELINES", () => {
  it("covers resting HR, respiration, SpO2, sleep and HRV only", () =>
    expect(Object.keys(GUIDELINES).sort()).toEqual(["hrv", "respiration", "rhr", "sleep", "spo2"]))
  it("every guideline cites at least one https source", () => {
    for (const g of Object.values(GUIDELINES)) {
      expect(g.sources.length).toBeGreaterThan(0)
      for (const s of g.sources) expect(s.url).toMatch(/^https:\/\/(doi\.org|www\.cdc\.gov)\//)
    }
  })
  it("chart bands have low < high; resting HR draws no band (athletes)", () => {
    for (const g of Object.values(GUIDELINES))
      if (g.band) expect(g.low).toBeLessThan(g.high as number)
    expect(GUIDELINES.rhr?.band).toBe(false)
    expect(GUIDELINES.respiration).toMatchObject({ low: 11.8, high: 19.2, band: true })
    expect(GUIDELINES.spo2).toMatchObject({ low: 95, high: 98, band: true })
  })
  it("resting HR cites several sources including an athlete consensus", () => {
    const urls = GUIDELINES.rhr?.sources.map((s) => s.url) ?? []
    expect(urls.length).toBeGreaterThanOrEqual(5)
    expect(urls).toContain("https://doi.org/10.1016/j.jacc.2017.01.015")
  })
})
