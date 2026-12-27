import { z } from "zod"
import { shiftDate } from "../athlete.js"
import { GarminError } from "./client.js"
import type { GarminClient } from "./load-client.js"

const WEIGHT_DAYS = 365
const VO2MAX_DAYS = 28

/** What Garmin knows about the athlete; null = no usable value. FTP, height and sex are not offered. */
export const garminProfileSchema = z.object({
  weightKg: z.number().nullable(),
  maxHeartRate: z.number().nullable(),
  thresholdHeartRate: z.number().nullable(),
  vo2max: z.number().nullable(),
})
export type GarminProfile = z.infer<typeof garminProfileSchema>

// Garmin sends 0 or odd values for things it does not know: anything implausible counts as missing.
const within = (min: number, max: number) => z.number().min(min).max(max).nullish().catch(null)

const ZonesIn = z
  .array(
    z.object({
      sport: z.string(),
      maxHeartRateUsed: within(100, 230),
      lactateThresholdHeartRateUsed: within(80, 230),
    })
  )
  .catch([])
const WeightIn = z
  .object({
    dailyWeightSummaries: z.array(
      z.object({
        summaryDate: z.string(),
        latestWeight: z.object({ weight: within(30_000, 300_000) }).nullish(),
      })
    ),
  })
  .catch({ dailyWeightSummaries: [] })
const Vo2In = z.object({ calendarDate: z.string(), vo2MaxPreciseValue: within(10, 100) }).nullish()
const Vo2maxIn = z.array(z.object({ generic: Vo2In, cycling: Vo2In })).catch([])

const newest = (values: { date: string; value: number | null | undefined }[]): number | null =>
  values.filter((v) => v.value != null).sort((a, b) => b.date.localeCompare(a.date))[0]?.value ??
  null

const tenths = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10)
const whole = (n: number | null | undefined) => (n == null ? null : Math.round(n))

export function mapGarminProfile(raw: {
  zones: unknown
  weight: unknown
  vo2max: unknown
}): GarminProfile {
  const zones = ZonesIn.parse(raw.zones)
  // Zones can differ per sport; the profile has one value, so take the general ones.
  const heart = zones.find((zone) => zone.sport === "DEFAULT") ?? zones[0]
  const grams = newest(
    WeightIn.parse(raw.weight).dailyWeightSummaries.map((d) => ({
      date: d.summaryDate,
      value: d.latestWeight?.weight,
    }))
  )
  const vo2max = newest(
    Vo2maxIn.parse(raw.vo2max).flatMap((day) => {
      const v = day.generic?.vo2MaxPreciseValue ? day.generic : day.cycling
      return v ? [{ date: v.calendarDate, value: v.vo2MaxPreciseValue }] : []
    })
  )
  return {
    weightKg: tenths(grams === null ? null : grams / 1000),
    maxHeartRate: whole(heart?.maxHeartRateUsed),
    thresholdHeartRate: whole(heart?.lactateThresholdHeartRateUsed),
    vo2max: tenths(vo2max),
  }
}

/** Reads the current values from Garmin without storing them: the athlete checks them first. */
export async function loadGarminProfile(
  client: GarminClient,
  today: string
): Promise<GarminProfile> {
  const get = async (path: string, params?: Record<string, string>) => {
    try {
      return await client.get<unknown>(path, params)
    } catch (e) {
      if (e instanceof GarminError && e.status === 404) return null // nothing recorded
      throw e
    }
  }
  // One after the other: no parallel bursts against Garmin (rate limits).
  const zones = await get("/biometric-service/heartRateZones/v2")
  const weight = await get(
    `/weight-service/weight/range/${shiftDate(today, 1 - WEIGHT_DAYS)}/${today}`,
    { includeAll: "true" }
  )
  const vo2max = await get(
    `/metrics-service/metrics/maxmet/daily/${shiftDate(today, 1 - VO2MAX_DAYS)}/${today}`
  )
  return mapGarminProfile({ zones, weight, vo2max })
}
