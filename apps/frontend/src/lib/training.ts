import type { Overview, PlanGoalEvent, PlanView, Target } from "@fitcoach/shared"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "./api"
import { formatMinutes, localDate } from "./utils"

export const overviewKey = (date: string) => ["training", date]

/** Today's readiness, load and plan; the API re-plans on every read. */
export function useOverview(enabled = true) {
  const date = localDate()
  return useQuery<Overview>({
    queryKey: overviewKey(date),
    queryFn: () => api.get(`/training/overview?date=${date}`),
    enabled,
  })
}

/** Sends a change; the API answers with the re-planned overview. */
export function usePlanUpdate<T extends object>(path: string) {
  const qc = useQueryClient()
  const date = localDate()
  return useMutation({
    mutationFn: (body: T) => api.put<Overview>(path, { ...body, date }),
    onSuccess: (o) => {
      qc.setQueryData(overviewKey(date), o)
      void qc.invalidateQueries({ queryKey: ["recap"] })
    },
  })
}

/** Events still to come, the next one first. */
export const upcomingEvents = (plan: Pick<PlanView, "events">): PlanGoalEvent[] =>
  plan.events.filter((e) => e.date > localDate())

/** Totals and estimates, rounded: to 5 minutes, from 20 hours on to whole hours. */
export const formatHours = (minutes: number) => {
  const step = minutes < 1200 ? 5 : 60
  return formatMinutes(Math.round(minutes / step) * step)
}

/** "holiday" or "sick" when the day is taken off. */
export const offKind = (plan: Pick<PlanView, "timeOff">, day: string) =>
  plan.timeOff.find((o) => day >= o.from && day <= o.to)?.kind

export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const mondayOf = (date: string) =>
  addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7))
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export const formatDay = (date: string, locale: string, o: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: "UTC" })

/** Seconds as m:ss or h:mm:ss. */
export function formatClock(seconds: number): string {
  const s = Math.round(seconds)
  const two = (n: number) => String(n).padStart(2, "0")
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** "4:45" → 285; null for anything else. */
export function parseClock(text: string): number | null {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export const formatRange = (r: Target, unit: string) => `${r.low}–${r.high} ${unit}`
export const formatPaceRange = (r: Target, unit: string) =>
  `${formatClock(r.low)}–${formatClock(r.high)} ${unit}`
