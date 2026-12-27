import bundled from "../data/race-calendar.json" with { type: "json" }
import { env } from "../env.js"
import { CalendarSchema, type Race, rollForward } from "./race-calendar.js"

const REFRESH_MS = 24 * 3_600_000
let current: Race[] = CalendarSchema.parse(bundled)
let checkedAt = 0

async function refresh(): Promise<void> {
  const res = await fetch(env.RACE_CALENDAR_URL, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  current = CalendarSchema.parse(await res.json())
}

/**
 * Race calendar with upcoming editions. Answers at once from memory (at first the bundled file)
 * and looks for a newer list in the background once a day.
 */
export function loadCalendar(today: string): Race[] {
  if (Date.now() - checkedAt > REFRESH_MS) {
    checkedAt = Date.now()
    refresh().catch((err: unknown) =>
      console.warn("race calendar not refreshed:", err instanceof Error ? err.name : "unknown")
    )
  }
  return current.map((r) => rollForward(r, today))
}
