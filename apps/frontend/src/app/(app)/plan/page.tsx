"use client"

import { PageHeader } from "@/components/page-header"
import { FtpCard } from "@/components/training/ftp-card"
import { GoalsCard, LevelCard } from "@/components/training/goals-card"
import { PlanChanges } from "@/components/training/plan-changes"
import { PlanSetup } from "@/components/training/plan-setup"
import { PlanTimeline } from "@/components/training/plan-timeline"
import { ProgressChart } from "@/components/training/progress-chart"
import { TimeOffCard } from "@/components/training/time-off"
import { WeekList } from "@/components/training/week-list"
import { DayDialog, SourceLinks } from "@/components/training/workout-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatHours, mondayOf, useOverview } from "@/lib/training"
import { localDate } from "@/lib/utils"
import type { PlanView, TrainingSource } from "@fitcoach/shared"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

export default function PlanPage() {
  const { t } = useI18n()
  const { data, isError } = useOverview()
  const [editing, setEditing] = useState(false)
  const plan = data?.plan ?? null
  return (
    <div className="space-y-3">
      <PageHeader
        title={t.plan.title}
        action={
          plan &&
          !editing && (
            <Button
              variant="secondary"
              size="sm"
              className="bg-card"
              onClick={() => setEditing(true)}
            >
              {t.plan.edit}
            </Button>
          )
        }
      />
      {isError && (
        <Card role="alert" className="text-sm text-muted-foreground">
          {t.plan.loadFailed}
        </Card>
      )}
      {!data && !isError && <Skeleton className="h-96 w-full rounded-[20px]" />}
      {data && (!plan || editing) && (
        <>
          <PlanSetup plan={plan} onDone={() => setEditing(false)} />
          {plan && <EndPlan onDone={() => setEditing(false)} />}
        </>
      )}
      {plan && !editing && <Plan plan={plan} />}
    </div>
  )
}

function Plan({ plan }: Readonly<{ plan: PlanView }>) {
  const { t, locale } = useI18n()
  const [day, setDay] = useState<string | null>(null)
  const [view, setView] = useState<"both" | "level" | "hours">("both")
  const today = localDate()
  const week = plan.weeks.find((w) => w.start === mondayOf(today))
  const minutes = plan.workouts
    .filter((w) => w.date >= today && w.date < addDays(today, 7))
    .reduce((sum, w) => sum + w.minutes, 0)
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-3">
        <PlanChanges changes={plan.changes} />
        <Card data-testid="plan-week" className="sm:p-5">
          <div className="flex items-baseline justify-between gap-3 pb-1">
            <h2 className="font-semibold">{t.plan.nextDays}</h2>
            <p className="text-right text-xs text-muted-foreground">
              {week && `${week.recovery ? t.plan.recoveryWeek : t.plan.phase[week.phase]} · `}
              <span className="tabular-nums">{formatHours(minutes)}</span>
            </p>
          </div>
          <WeekList start={today} plan={plan} onOpen={setDay} />
          <p className="pt-2 text-xs text-muted-foreground">{t.plan.nextDaysHint}</p>
        </Card>
        <LevelCard plan={plan} t={t} locale={locale} />
        <Card data-testid="plan-course" className="sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{t.plan.course}</h2>
            <Segmented
              aria-label={t.plan.course}
              value={view}
              onChange={setView}
              options={(["both", "level", "hours"] as const).map((value) => ({
                value,
                label: t.plan.timeline.view[value],
              }))}
            />
          </div>
          <p className="mb-3 mt-1 text-xs text-muted-foreground">{t.plan.courseHint}</p>
          {view === "hours" ? (
            <PlanTimeline plan={plan} t={t} locale={locale} />
          ) : (
            <ProgressChart plan={plan} hours={view === "both"} t={t} locale={locale} />
          )}
        </Card>
      </div>
      <div className="space-y-3">
        <GoalsCard plan={plan} t={t} locale={locale} />
        {plan.sport !== "run" && (
          <Card className="space-y-3">
            <h2 className="font-semibold">{t.plan.ftp.title}</h2>
            <FtpCard />
          </Card>
        )}
        <TimeOffCard plan={plan} />
        <HowItWorks />
      </div>
      <DayDialog day={day} plan={plan} onClose={() => setDay(null)} />
    </div>
  )
}

const RULES = [
  "intensity",
  "intervals",
  "taper",
  "runSpike",
  "recovery",
  "feeling",
  "hrv",
  "ftp",
  "model",
] as const satisfies TrainingSource[]

function HowItWorks() {
  const { t } = useI18n()
  return (
    <Card className="text-sm">
      <p>{t.plan.adaptive}</p>
      <details className="mt-3">
        <summary className="cursor-pointer font-semibold">{t.plan.howItWorks}</summary>
        <ul className="mt-2 divide-y divide-border">
          {RULES.map((r) => (
            <li key={r} className="py-2">
              {t.plan.rules[r]}
              <div className="text-xs text-muted-foreground">
                <SourceLinks keys={[r]} />
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">{t.plan.rulesNote}</p>
      </details>
      <p className="mt-3 text-xs text-muted-foreground">{t.plan.disclaimer}</p>
    </Card>
  )
}

function EndPlan({ onDone }: Readonly<{ onDone: () => void }>) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const end = useMutation({
    mutationFn: () => api.delete("/training/plan"),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["training"] })
      void qc.invalidateQueries({ queryKey: ["recap"] })
      onDone()
    },
  })
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">{t.plan.endHint}</p>
      <div className="flex gap-2">
        {asking && (
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
            {t.plan.cancel}
          </Button>
        )}
        <Button
          variant={asking ? "destructive" : "secondary"}
          size="sm"
          disabled={end.isPending}
          onClick={() => (asking ? end.mutate() : setAsking(true))}
        >
          {asking ? t.plan.endConfirm : t.plan.end}
        </Button>
      </div>
      {end.isError && <p className="w-full text-sm text-destructive">{t.plan.saveFailed}</p>}
    </Card>
  )
}
