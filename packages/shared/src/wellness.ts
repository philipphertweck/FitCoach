import { z } from "zod"

/** Home recovery tiles that open a detail view. */
export const WellnessMetricSchema = z.enum([
  "sleep",
  "hrv",
  "battery",
  "stress",
  "rhr",
  "respiration",
  "spo2",
  "calories",
])
export type WellnessMetric = z.infer<typeof WellnessMetricSchema>

export const WellnessPeriodSchema = z.enum(["7d", "30d", "90d", "1y"])
export type WellnessPeriod = z.infer<typeof WellnessPeriodSchema>

export const PERIOD_DAYS: Record<WellnessPeriod, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
}
