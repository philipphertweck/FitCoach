"use client"

import { StepChart } from "@/components/training/step-chart"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import { formatDay, formatPaceRange, formatRange, overviewKey } from "@/lib/training"
import { localDate } from "@/lib/utils"
import {
  type Overview,
  type PlanReason,
  type PlanView,
  type PlanWorkout,
  type Step,
  TRAINING_SOURCES,
  type TrainingSource,
  type WorkoutType,
} from "@fitcoach/shared"
import * as Dialog from "@radix-ui/react-dialog"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"

const TYPE_SOURCES: Record<WorkoutType, TrainingSource[]> = {
  recovery: [],
  endurance: ["intensity"],
  long: ["intensity"],
  tempo: ["intensity"],
  threshold: ["intensity", "ftp"],
  vo2: ["intervals"],
  race_pace: [],
  brick: [],
  event: ["taper"],
}
const REASON_SOURCES: Record<PlanReason, TrainingSource[]> = {
  recovery_week: [],
  taper: ["taper"],
  low_readiness: ["recovery", "hrv"],
  day_changed: [],
  run_cap: ["runSpike"],
}

export function SourceLinks({ keys }: Readonly<{ keys: TrainingSource[] }>) {
  return (
    <ul className="space-y-1">
      {keys.map((k) => (
        <li key={k}>
          <a
            href={TRAINING_SOURCES[k].url}
            target="_blank"
            rel="noopener noreferrer"
            title={TRAINING_SOURCES[k].title}
            className="underline"
          >
            {TRAINING_SOURCES[k].label}
          </a>
        </li>
      ))}
    </ul>
  )
}

function target(s: Step, workout: PlanWorkout): string {
  const swim = (s.discipline ?? workout.sport) === "swim"
  const parts: string[] = []
  if (s.power) parts.push(formatRange(s.power, "W"))
  if (s.pace) parts.push(formatPaceRange(s.pace, swim ? "/100 m" : "/km"))
  if (s.heartRate) parts.push(formatRange(s.heartRate, "bpm"))
  return parts.join(" · ")
}

export function StepList({ workout, t }: Readonly<{ workout: PlanWorkout; t: Dict }>) {
  return (
    <ul className="divide-y divide-border">
      {workout.steps.map((s, i) => {
        const what = s.discipline ? t.plan.sport[s.discipline] : t.plan.step[s.kind]
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: static list, order is identity
            key={i}
            className="flex items-baseline justify-between gap-3 py-2 text-sm"
          >
            <span>
              <b className="font-semibold tabular-nums">
                {s.repeat ? `${s.repeat} × ` : ""}
                {t.plan.minutes(s.minutes)}
              </b>{" "}
              {what}
            </span>
            <span className="text-right text-xs tabular-nums text-muted-foreground">
              {t.plan.zone(s.zone)}
              {target(s, workout) && ` · ${target(s, workout)}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** One day of the plan: the workout with its reasons, and the time available on that day. */
export function DayDialog({
  day,
  plan,
  onClose,
}: Readonly<{ day: string | null; plan: PlanView; onClose: () => void }>) {
  const { t } = useI18n()
  return (
    <Dialog.Root open={day !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          data-testid="day-dialog"
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 max-h-[88vh] overflow-y-auto rounded-t-[20px] bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[560px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:p-5"
        >
          {day && <Body day={day} plan={plan} />}
          <Dialog.Close
            aria-label={t.detail.close}
            className="absolute right-3 top-3 rounded-full p-1.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Body({ day, plan }: Readonly<{ day: string; plan: PlanView }>) {
  const { t, locale } = useI18n()
  const workout = plan.workouts.find((w) => w.date === day)
  const today = localDate()
  return (
    <div className="space-y-4">
      <div className="pr-8">
        <p className="text-xs font-semibold text-muted-foreground">
          {formatDay(day, locale, { weekday: "long", day: "numeric", month: "long" })}
        </p>
        <Dialog.Title className="text-2xl font-bold tracking-tight">
          {workout ? t.plan.type[workout.type] : t.plan.restDay}
        </Dialog.Title>
        <p className="text-sm text-muted-foreground">
          {workout ? (
            <span title={t.plan.loadHint}>
              {t.plan.sport[workout.sport]} · {t.plan.minutes(workout.minutes)} · {t.plan.load}{" "}
              {workout.load}
            </span>
          ) : (
            t.plan.restHint
          )}
        </p>
      </div>
      {workout && <WorkoutBody workout={workout} />}
      {workout?.status === "done" && <Rating workout={workout} />}
      {day >= today && workout?.status !== "done" && workout?.type !== "event" && (
        <DayTime day={day} plan={plan} />
      )}
    </div>
  )
}

function WorkoutBody({ workout }: Readonly<{ workout: PlanWorkout }>) {
  const { t } = useI18n()
  const sources = [
    ...new Set([
      ...TYPE_SOURCES[workout.type],
      ...(workout.reason ? REASON_SOURCES[workout.reason] : []),
    ]),
  ]
  return (
    <>
      <StepChart steps={workout.steps} label={t.plan.type[workout.type]} />
      <section>
        <h3 className="text-sm font-semibold">{t.plan.stepsTitle}</h3>
        <StepList workout={workout} t={t} />
      </section>
      <section className="rounded-xl bg-muted/50 p-3 text-sm leading-relaxed">
        <h3 className="font-semibold">{t.plan.whyTitle}</h3>
        <p>{t.plan.why[workout.type]}</p>
        {workout.reason && <p className="mt-1">{t.plan.reason[workout.reason]}</p>}
        <div className="mt-2 text-xs text-muted-foreground">
          {sources.length ? (
            <details>
              <summary className="cursor-pointer">{t.plan.sources}</summary>
              <div className="mt-1">
                <SourceLinks keys={sources} />
              </div>
            </details>
          ) : (
            t.plan.ruleOfThumb
          )}
        </div>
      </section>
    </>
  )
}

const chip = "h-9 rounded-full px-3 text-xs"

function Rating({ workout }: Readonly<{ workout: PlanWorkout }>) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const rate = useMutation({
    mutationFn: (rating: number) => api.put(`/training/workouts/${workout.id}/rating`, { rating }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["training"] }),
  })
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t.plan.howWasIt}</h3>
      <div className="flex flex-wrap gap-2">
        {([1, 2, 3] as const).map((r) => (
          <Button
            key={r}
            className={chip}
            variant={workout.rating === r ? "default" : "secondary"}
            aria-pressed={workout.rating === r}
            disabled={rate.isPending}
            onClick={() => rate.mutate(r)}
          >
            {t.plan.rating[r]}
          </Button>
        ))}
      </div>
      {rate.isError && <p className="mt-2 text-sm text-destructive">{t.plan.saveFailed}</p>}
    </section>
  )
}

const TIMES = [30, 45, 60, 90, 120, 180]

function DayTime({ day, plan }: Readonly<{ day: string; plan: PlanView }>) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const date = localDate()
  const change = plan.dayChanges[day]
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7
  const minutes = change?.minutes ?? plan.availability[weekday]
  const easy = change?.easy ?? false
  const save = useMutation({
    mutationFn: (body: { minutes: number | null; easy: boolean }) =>
      api.put<Overview>("/training/plan/day", { day, date, ...body }),
    onSuccess: (o) => {
      qc.setQueryData(overviewKey(date), o)
      void qc.invalidateQueries({ queryKey: ["recap"] })
    },
  })
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t.plan.changeDay}</h3>
      <div className="flex flex-wrap gap-2">
        {[0, ...TIMES].map((m) => (
          <Button
            key={m}
            className={chip}
            variant={minutes === m ? "default" : "secondary"}
            aria-pressed={minutes === m}
            disabled={save.isPending}
            onClick={() => save.mutate({ minutes: m, easy: m > 0 && easy })}
          >
            {m === 0 ? t.plan.noTraining : t.plan.minutes(m)}
          </Button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          className={chip}
          variant={easy ? "default" : "secondary"}
          aria-pressed={easy}
          disabled={save.isPending || minutes === 0}
          onClick={() => save.mutate({ minutes, easy: !easy })}
        >
          {t.plan.easyOnly}
        </Button>
        {change && (
          <Button
            className={chip}
            variant="ghost"
            disabled={save.isPending}
            onClick={() => save.mutate({ minutes: null, easy: false })}
          >
            {t.plan.reset}
          </Button>
        )}
      </div>
      {save.isError && <p className="mt-2 text-sm text-destructive">{t.plan.saveFailed}</p>}
    </section>
  )
}
