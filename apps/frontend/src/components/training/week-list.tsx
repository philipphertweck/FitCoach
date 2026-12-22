"use client"

import { SportIcon } from "@/components/summary/activity-row"
import { StepChart } from "@/components/training/step-chart"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatDay, mondayOf } from "@/lib/training"
import { offKind } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { PlanView, PlanWorkout } from "@fitcoach/shared"
import { Check, Moon } from "lucide-react"

const status = (w: PlanWorkout, t: Dict) => {
  if (w.status === "done") return t.plan.done
  return w.status === "missed" ? t.plan.missed : null
}

/** The seven days from `start`; every day opens its details. */
export function WeekList({
  start,
  plan,
  onOpen,
}: Readonly<{ start: string; plan: PlanView; onOpen: (day: string) => void }>) {
  const { t, locale } = useI18n()
  const today = localDate()
  return (
    <ul className="divide-y divide-border">
      {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((day) => {
        const w = plan.workouts.find((x) => x.date === day)
        const off = offKind(plan, day)
        const free = off ? t.plan.timeOff[off] : t.plan.restDay
        const state = w && status(w, t)
        return (
          <li key={day}>
            <button
              type="button"
              data-testid={`day-${day}`}
              onClick={() => onOpen(day)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                w?.status === "missed" && "opacity-60"
              )}
            >
              <span className="w-9 shrink-0 text-center">
                <span className="block text-[11px] font-semibold uppercase text-muted-foreground">
                  {formatDay(day, locale, { weekday: "short" })}
                </span>
                <span
                  className={cn(
                    "mx-auto flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
                    day === today && "bg-primary text-primary-foreground"
                  )}
                >
                  {Number(day.slice(8))}
                </span>
              </span>
              {w ? (
                <SportIcon sport={w.sport} />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground">
                  <Moon className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn("block truncate", w ? "font-semibold" : "text-muted-foreground")}
                >
                  {w ? t.plan.type[w.type] : free}
                </span>
                {w && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {[t.plan.sport[w.sport], state].filter(Boolean).join(" · ")}
                  </span>
                )}
              </span>
              {w && (
                <span className="hidden w-32 shrink-0 sm:block">
                  <StepChart steps={w.steps} label={t.plan.stepsTitle} className="h-8" />
                </span>
              )}
              {w?.status === "done" && (
                <Check className="h-5 w-5 shrink-0 text-metric-form" aria-hidden="true" />
              )}
              {w && (
                <span className="w-20 shrink-0 text-right font-bold tabular-nums">
                  {t.plan.minutes(w.minutes)}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Compact Monday–Sunday strip for the home screen. */
export function WeekStrip({
  workouts,
  onOpen,
}: Readonly<{ workouts: PlanWorkout[]; onOpen: (day: string) => void }>) {
  const { t, locale } = useI18n()
  const today = localDate()
  const start = mondayOf(today)
  return (
    <div data-testid="week-strip" className="grid grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((day) => {
        const w = workouts.find((x) => x.date === day)
        const name = w ? `${t.plan.type[w.type]}, ${t.plan.minutes(w.minutes)}` : t.plan.restDay
        const label = [name, w && status(w, t)].filter(Boolean).join(", ")
        return (
          <button
            key={day}
            type="button"
            aria-label={`${formatDay(day, locale, { weekday: "long" })}: ${label}`}
            onClick={() => onOpen(day)}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-2xl py-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              day === today && "bg-muted",
              w?.status === "missed" && "opacity-50"
            )}
          >
            <span
              className={cn(
                "text-[11px] font-semibold uppercase",
                day === today ? "text-primary" : "text-muted-foreground"
              )}
            >
              {formatDay(day, locale, { weekday: "short" })}
            </span>
            {w ? (
              <span className="relative">
                <SportIcon sport={w.sport} />
                {w.status === "done" && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-metric-form text-white">
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </span>
                )}
              </span>
            ) : (
              <span className="flex h-10 w-10 items-center justify-center text-muted-foreground">
                <Moon className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <span className="text-xs font-semibold tabular-nums">{w ? w.minutes : "–"}</span>
            <span className="hidden w-full truncate px-1 text-xs text-muted-foreground lg:block">
              {w ? t.plan.type[w.type] : t.plan.restDay}
            </span>
          </button>
        )
      })}
    </div>
  )
}
