import { describe, expect, it } from "vitest"
import type { DailyWellness } from "../db/schema.js"
import { metricValue, normalRange, trend, weeklyAverages } from "./wellness-stats.js"

const addDays = (d: string, n: number) =>
  new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const pts = (vals: number[], step = 1) =>
  vals.map((value, i) => ({ date: addDays("2026-01-01", i * step), value }))

describe("normalRange", () => {
  it("null below 14 values", () => expect(normalRange(Array(13).fill(50))).toBeNull())
  it("mean ± population SD", () =>
    expect(normalRange([...Array(7).fill(40), ...Array(7).fill(50)])).toEqual({
      mean: 45,
      sd: 5,
      low: 40,
      high: 50,
    }))
})

describe("trend", () => {
  it("flat series is stable", () => expect(trend(pts([50, 50, 50, 50]), 2)).toBe("stable"))
  it("change > 0.5 SD is rising", () => expect(trend(pts([44, 45, 46, 47]), 2)).toBe("rising"))
  it("change ≤ 0.5 SD is stable", () =>
    expect(trend(pts([50, 50.2, 50.4, 50.6]), 2)).toBe("stable"))
  it("falling", () => expect(trend(pts([60, 55, 50]), 2)).toBe("falling"))
  it("gaps: change uses day offsets, not indexes", () => {
    // days 0, 1, 2, 40: by index the slope is 0 (stable); by days the late drop dominates → falling
    const p = [...pts([50, 60, 60]), { date: addDays("2026-01-01", 40), value: 50 }]
    expect(trend(p, 5)).toBe("falling")
  })
  it("fewer than 3 points → null", () => expect(trend(pts([1, 2]), 1)).toBeNull())
  it("no reference SD → uses the series SD", () =>
    expect(trend(pts([40, 50, 60]), null)).toBe("rising"))
})

describe("weeklyAverages", () => {
  it("averages per Monday-week", () =>
    expect(
      weeklyAverages([
        { date: "2026-11-30", value: 10 }, // Mon
        { date: "2026-12-02", value: 20 }, // Wed
        { date: "2026-12-07", value: 30 }, // next Mon
      ])
    ).toEqual([
      { date: "2026-11-30", value: 15 },
      { date: "2026-12-07", value: 30 },
    ]))
  it("a Sunday belongs to the week that started the Monday before", () =>
    expect(weeklyAverages([{ date: "2026-12-06", value: 7 }])).toEqual([
      { date: "2026-11-30", value: 7 },
    ]))
})

describe("metricValue", () => {
  const row = {
    sleepScore: 80,
    sleepSeconds: 27000,
    hrvLastNight: 55,
    bodyBatteryAtWake: 74,
    stressAvg: 22,
    restingHeartRate: 51,
    respirationAvg: 14.2,
    spo2Avg: 95,
    caloriesTotal: 2450,
  } as DailyWellness
  it("sleep: score, or hours when the unit is h", () => {
    expect(metricValue("sleep", row, "score")).toBe(80)
    expect(metricValue("sleep", row, "h")).toBe(7.5)
  })
  it("maps every other metric to its column", () => {
    expect(metricValue("hrv", row, "score")).toBe(55)
    expect(metricValue("battery", row, "score")).toBe(74)
    expect(metricValue("stress", row, "score")).toBe(22)
    expect(metricValue("rhr", row, "score")).toBe(51)
    expect(metricValue("respiration", row, "score")).toBe(14.2)
    expect(metricValue("spo2", row, "score")).toBe(95)
    expect(metricValue("calories", row, "score")).toBe(2450)
  })
  it("null column → null", () =>
    expect(metricValue("rhr", { ...row, restingHeartRate: null }, "score")).toBeNull())
})
