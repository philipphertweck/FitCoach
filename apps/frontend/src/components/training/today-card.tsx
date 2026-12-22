"use client"

import { StepChart } from "@/components/training/step-chart"
import { WeekStrip } from "@/components/training/week-list"
import { DayDialog } from "@/components/training/workout-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import { daysBetween, formatDay, formatPaceRange, formatRange, useOverview } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { PlanEvent, PlanWorkout, Readiness } from "@fitcoach/shared"
import { ChevronRight, CircleAlert, CircleCheck, Flag } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

const DOT: Record<Readiness["level"], string> = {
  good: "bg-metric-form",
  moderate: "bg-metric-fatigue",
  low: "bg-destructive",
  unknown: "bg-muted-foreground",
}

function signalValue(s: Readiness["signals"][number], locale: string) {
  const unit = { hrv: " ms", rhr: " bpm", sleep: " h", form: "" }[s.key]
  return `${s.value.toLocaleString(locale)}${unit}`
}

function ReadinessBlock({ readiness }: Readonly<{ readiness: Readiness }>) {
  const { t, locale } = useI18n()
  return (
    <div data-testid="readiness">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {t.plan.readiness.label}
      </p>
      <p className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
        <span className={cn("h-3 w-3 shrink-0 rounded-full", DOT[readiness.level])} />
        {t.plan.readiness[readiness.level]}
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {readiness.signals.map((s) => {
          const Icon = s.ok ? CircleCheck : CircleAlert
          return (
            <li key={s.key} className="flex items-center gap-1.5">
              <Icon
                role="img"
                aria-label={s.ok ? t.plan.signalOk : t.plan.signalBad}
                className={cn(
                  "h-4 w-4 shrink-0",
                  s.ok ? "text-metric-form" : "text-metric-fatigue"
                )}
              />
              <span className="text-muted-foreground">{t.plan.signal[s.key]}</span>
              <span className="ml-auto whitespace-nowrap font-semibold tabular-nums">
                {signalValue(s, locale)}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Target of the main part: power, pace or heart rate, whichever fits best. */
function mainTarget(w: PlanWorkout): string | null {
  const s = w.steps.find((x) => x.kind === "work") ?? w.steps[0]
  if (s.power) return formatRange(s.power, "W")
  if (s.pace) return formatPaceRange(s.pace, w.sport === "swim" ? "/100 m" : "/km")
  return s.heartRate ? formatRange(s.heartRate, "bpm") : null
}

function TodayWorkout({
  workout: w,
  onOpen,
}: Readonly<{ workout: PlanWorkout | undefined; onOpen: () => void }>) {
  const { t } = useI18n()
  const target = w && mainTarget(w)
  return (
    <button
      type="button"
      data-testid="today-workout"
      onClick={onOpen}
      className="w-full rounded-2xl bg-muted/60 p-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {w ? `${t.plan.today} · ${t.plan.sport[w.sport]}` : t.plan.today}
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="mt-1 block text-2xl font-bold tracking-tight">
        {w ? t.plan.type[w.type] : t.plan.restDay}
      </span>
      {w ? (
        <>
          <span className="block text-sm text-muted-foreground">
            {[t.plan.minutes(w.minutes), target, w.status === "done" && t.plan.done]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <StepChart steps={w.steps} label={t.plan.type[w.type]} className="mt-3 h-14" />
          {w.reason && <span className="mt-2 block text-sm">{t.plan.reason[w.reason]}</span>}
        </>
      ) : (
        <span className="block text-sm text-muted-foreground">{t.plan.restHint}</span>
      )}
    </button>
  )
}

export function EventLine({ event, t }: Readonly<{ event: PlanEvent; t: Dict }>) {
  const { locale } = useI18n()
  const days = daysBetween(localDate(), event.date)
  return (
    <div className="flex items-center gap-3" data-testid="event-line">
      <Flag className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{event.name}</span>
        <span className="block text-xs text-muted-foreground">
          {formatDay(event.date, locale, { day: "numeric", month: "long", year: "numeric" })}
        </span>
      </span>
      {days >= 0 && (
        <span className="shrink-0 text-sm font-bold tabular-nums">
          {days === 0 ? t.plan.today : t.plan.daysToGo(days)}
        </span>
      )}
    </div>
  )
}

/** Home screen: how ready am I, what is on today, how does the week look. */
export function TodayCard({ enabled }: Readonly<{ enabled: boolean }>) {
  const { t } = useI18n()
  const { data, isError } = useOverview(enabled)
  const [day, setDay] = useState<string | null>(null)
  if (isError)
    return (
      <Card className="text-sm text-muted-foreground" role="alert">
        {t.plan.loadFailed}
      </Card>
    )
  if (!data) return <Skeleton className="h-56 w-full rounded-[20px]" />
  const { plan, readiness } = data
  const today = localDate()
  return (
    <Card data-testid="today-card" className="space-y-4 sm:p-5">
      <div className="grid gap-4 md:grid-cols-[1fr_1.4fr] md:gap-6">
        <ReadinessBlock readiness={readiness} />
        {plan ? (
          <TodayWorkout
            workout={plan.workouts.find((w) => w.date === today)}
            onOpen={() => setDay(today)}
          />
        ) : (
          <div className="flex flex-col items-start justify-center gap-3 rounded-2xl bg-muted/60 p-4">
            <p className="text-sm">{t.plan.noPlan}</p>
            <Button asChild>
              <Link href="/plan">{t.plan.create}</Link>
            </Button>
          </div>
        )}
      </div>
      {plan && (
        <>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <h2 className="font-semibold">{t.plan.week}</h2>
              <Link href="/plan" className="text-sm text-primary">
                {t.plan.openPlan}
              </Link>
            </div>
            <WeekStrip workouts={plan.workouts} onOpen={setDay} />
          </div>
          {plan.event && (
            <div className="border-t border-border pt-3">
              <EventLine event={plan.event} t={t} />
            </div>
          )}
          <DayDialog day={day} plan={plan} onClose={() => setDay(null)} />
        </>
      )}
    </Card>
  )
}
