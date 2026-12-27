"use client"

import { Feeling } from "@/components/training/feeling"
import { StepChart } from "@/components/training/step-chart"
import { WeekStrip } from "@/components/training/week-list"
import { DayDialog } from "@/components/training/workout-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import {
  daysBetween,
  formatDay,
  formatHours,
  formatPaceRange,
  formatRange,
  offKind,
  upcomingEvents,
  useOverview,
} from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { Overview, PlanEvent, PlanView, PlanWorkout, Readiness } from "@fitcoach/shared"
import { Check, ChevronRight, CircleAlert, CircleCheck, Flag, TriangleAlert } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

const DOT: Record<Readiness["level"], string> = {
  good: "bg-metric-form",
  moderate: "bg-metric-fatigue",
  low: "bg-destructive",
  unknown: "bg-muted-foreground",
}

function signalValue(s: Readiness["signals"][number], locale: string) {
  if (s.key === "sleep") return formatHours(s.value * 60)
  const unit = { hrv: " ms", rhr: " bpm", form: "", feeling: "" }[s.key]
  return `${s.value.toLocaleString(locale)}${unit}`
}

function ReadinessCard({ readiness }: Readonly<{ readiness: Readiness }>) {
  const { t, locale } = useI18n()
  const measured = readiness.signals.filter((s) => s.key !== "feeling")
  return (
    <Card data-testid="readiness" className="flex flex-col gap-4 sm:p-5">
      <div>
        <h2 className="text-sm font-medium text-muted-foreground">{t.plan.readiness.label}</h2>
        <p className="mt-0.5 flex items-center gap-2.5 text-2xl font-bold tracking-tight">
          <span className={cn("h-3 w-3 shrink-0 rounded-full", DOT[readiness.level])} />
          {t.plan.readiness[readiness.level]}
        </p>
      </div>
      {measured.length > 0 && (
        <ul className="space-y-2 text-sm">
          {measured.map((s) => {
            const Icon = s.ok ? CircleCheck : CircleAlert
            return (
              <li key={s.key} className="flex items-center gap-2">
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
      )}
      <div className="mt-auto border-t border-border pt-3">
        <Feeling readiness={readiness} />
      </div>
    </Card>
  )
}

/** Target of the main part: power, pace or heart rate, whichever fits best. */
function mainTarget(w: PlanWorkout): string | null {
  const s = w.steps.find((x) => x.kind === "work") ?? w.steps[0]
  if (s.power) return formatRange(s.power, "W")
  if (s.pace) return formatPaceRange(s.pace, w.sport === "swim" ? "/100 m" : "/km")
  return s.heartRate ? formatRange(s.heartRate, "bpm") : null
}

const BAR: Record<PlanWorkout["sport"], string> = {
  run: "bg-sport-run",
  ride: "bg-sport-ride",
  swim: "bg-sport-swim",
  triathlon: "bg-primary",
}

const HERO =
  "hero flex w-full flex-col rounded-[20px] p-5 text-left sm:p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"

/** The one thing to know when opening the app: what is on today. */
function TodayWorkout({ plan, onOpen }: Readonly<{ plan: PlanView; onOpen: () => void }>) {
  const { t } = useI18n()
  const today = localDate()
  const w = plan.workouts.find((x) => x.date === today)
  const off = offKind(plan, today)
  const target = w && mainTarget(w)
  const restTitle = off ? t.plan.timeOff[off] : t.plan.restDay
  return (
    <button type="button" data-testid="today-workout" onClick={onOpen} className={HERO}>
      <span className="flex w-full items-center justify-between text-sm font-medium text-white/70">
        {w ? `${t.plan.today} · ${t.plan.sport[w.sport]}` : t.plan.today}
        {w?.status === "done" ? (
          <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t.plan.done}
          </span>
        ) : (
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        )}
      </span>
      <span className="mt-1 block text-3xl font-bold tracking-tight sm:text-4xl">
        {w ? t.plan.type[w.type] : restTitle}
      </span>
      {w ? (
        <>
          <span className="mt-2 flex flex-wrap gap-x-4 text-lg font-semibold tabular-nums">
            <span>{t.plan.minutes(w.minutes)}</span>
            {target && <span className="text-white/75">{target}</span>}
          </span>
          <span className="mt-auto block w-full pt-6">
            <StepChart
              steps={w.steps}
              label={t.plan.type[w.type]}
              className="h-20"
              bar={BAR[w.sport]}
            />
          </span>
          <span className="mt-4 block text-sm leading-relaxed text-white/75">
            {w.reason ? t.plan.reason[w.reason] : t.plan.why[w.type]}
          </span>
        </>
      ) : (
        <>
          <span className="mt-2 block text-white/75">
            {off ? t.plan.timeOff.today : t.plan.restHint}
          </span>
          <span className="mt-auto pt-6 text-sm font-semibold">{t.plan.trainAnyway}</span>
        </>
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
        <span className="block break-words font-semibold leading-snug">{event.name}</span>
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

/** Recovery has been off for days, not just last night. */
function EarlyWarning({
  strain,
  planned,
}: Readonly<{ strain: Overview["strain"]; planned: boolean }>) {
  const { t, locale } = useI18n()
  const w = t.plan.strain
  const signals = new Intl.ListFormat(locale).format(strain.map((key) => t.plan.signal[key]))
  return (
    <Card data-testid="early-warning" className="flex gap-3 text-sm">
      <TriangleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-metric-fatigue" />
      <div className="space-y-1">
        <h2 className="font-semibold">{w.title}</h2>
        <p>
          {w.signals(signals)} {planned && w.plan}
        </p>
        <p className="text-xs text-muted-foreground">{w.hint}</p>
      </div>
    </Card>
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
  if (!data) return <Skeleton className="h-72 w-full rounded-[20px]" />
  const { plan, readiness, strain } = data
  const goals = plan ? upcomingEvents(plan) : []
  return (
    <div data-testid="today-card" className="space-y-3">
      {strain.length > 0 && <EarlyWarning strain={strain} planned={plan !== null} />}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        {plan ? (
          <TodayWorkout plan={plan} onOpen={() => setDay(localDate())} />
        ) : (
          <div className={cn(HERO, "items-start justify-center gap-4")}>
            <p className="max-w-md text-xl font-semibold leading-snug">{t.plan.noPlan}</p>
            <Button asChild>
              <Link href="/plan">{t.plan.create}</Link>
            </Button>
          </div>
        )}
        <ReadinessCard readiness={readiness} />
      </div>
      {plan && (
        <Card className="space-y-3 sm:p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{t.plan.week}</h2>
            <Link href="/plan" className="-my-3 py-3 text-sm font-medium text-primary">
              {t.plan.openPlan}
            </Link>
          </div>
          <WeekStrip workouts={plan.workouts} onOpen={setDay} />
          {goals.length > 0 && (
            <div className="border-t border-border pt-3">
              <EventLine event={goals[0]} t={t} />
              {goals.length > 1 && (
                <p className="mt-1 pl-8 text-xs text-muted-foreground">
                  {t.plan.afterwards}{" "}
                  {goals
                    .slice(1)
                    .map((e) => e.name)
                    .join(" → ")}
                </p>
              )}
            </div>
          )}
          <DayDialog day={day} plan={plan} onClose={() => setDay(null)} />
        </Card>
      )}
    </div>
  )
}
