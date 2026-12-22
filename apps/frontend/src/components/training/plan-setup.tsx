"use client"

import { EventPicker, fitsPlan } from "@/components/training/event-picker"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Segmented } from "@/components/ui/segmented"
import { api } from "@/lib/api"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatDay, mondayOf, overviewKey } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { CreatePlan, Overview, PlanEvent, PlanView } from "@fitcoach/shared"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useState } from "react"

const SPORTS = ["run", "ride", "run_ride", "triathlon"] as const
const GOALS = ["event", "base", "faster", "comeback", "maintain"] as const
const TIMES = [0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300]

function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
}: Readonly<{
  name: string
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (v: T) => void
}>) {
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            "cursor-pointer rounded-2xl border-2 border-transparent bg-muted/60 p-3 transition-colors hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            o.value === value && "border-primary bg-primary/10"
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span className="block text-sm font-semibold">{o.label}</span>
          {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
        </label>
      ))}
    </div>
  )
}

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-semibold">{title}</legend>
      {children}
    </fieldset>
  )
}

export function PlanSetup({
  plan,
  onDone,
}: Readonly<{ plan: PlanView | null; onDone: () => void }>) {
  const { t, locale } = useI18n()
  const s = t.plan.setup
  const qc = useQueryClient()
  const date = localDate()
  const [form, setForm] = useState<Omit<CreatePlan, "date">>({
    sport: plan?.sport ?? "run",
    goal: plan?.goal ?? "event",
    level: plan?.level ?? "recreational",
    availability: plan?.availability ?? [0, 60, 0, 60, 0, 90, 60],
    event: plan?.event ?? null,
  })
  const create = useMutation({
    mutationFn: () =>
      api.post<Overview>("/training/plan", {
        ...form,
        event: form.goal === "event" ? form.event : null,
        date,
      }),
    onSuccess: (o) => {
      qc.setQueryData(overviewKey(date), o)
      void qc.invalidateQueries({ queryKey: ["recap"] })
      onDone()
    },
  })
  const enoughDays = form.availability.filter((m) => m >= 20).length >= 2
  const needsEvent = form.goal === "event" && !form.event
  const setEvent = (event: PlanEvent | null) => setForm((f) => ({ ...f, event }))
  const monday = mondayOf(date)
  return (
    <Card className="space-y-7 sm:p-6" data-testid="plan-setup">
      <h2 className="text-xl font-bold tracking-tight">{s.title}</h2>
      <Section title={s.sport}>
        <Choice
          name="sport"
          value={form.sport}
          options={SPORTS.map((v) => ({ value: v, label: t.plan.sport[v] }))}
          onChange={(sport) =>
            setForm((f) => ({
              ...f,
              sport,
              event: f.event && fitsPlan(f.event, sport) ? f.event : null,
            }))
          }
        />
      </Section>
      <Section title={s.goal}>
        <Choice
          name="goal"
          value={form.goal}
          options={GOALS.map((v) => ({
            value: v,
            label: t.plan.goal[v],
            hint: t.plan.goalHint[v],
          }))}
          onChange={(goal) => setForm((f) => ({ ...f, goal }))}
        />
      </Section>
      {form.goal === "event" && (
        <Section title={s.event}>
          <EventPicker sport={form.sport} value={form.event} onChange={setEvent} />
        </Section>
      )}
      <Section title={s.time}>
        <p className="text-sm text-muted-foreground">{s.timeHint}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {form.availability.map((minutes, i) => {
            const day = formatDay(addDays(monday, i), locale, { weekday: "long" })
            const id = `time-${i}`
            return (
              <div key={id} className="space-y-1">
                <Label htmlFor={id}>{day}</Label>
                <select
                  id={id}
                  value={minutes}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      availability: f.availability.map((m, j) =>
                        j === i ? Number(e.target.value) : m
                      ),
                    }))
                  }
                  className="h-10 w-full rounded-xl border-0 bg-muted px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {TIMES.map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? s.none : t.plan.minutes(m)}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
      </Section>
      <Section title={s.level}>
        <Segmented
          aria-label={s.level}
          value={form.level}
          onChange={(level) => setForm((f) => ({ ...f, level }))}
          options={[
            { value: "recreational", label: s.recreational },
            { value: "competitive", label: s.competitive },
          ]}
        />
        <p className="text-xs text-muted-foreground">{s.levelHint}</p>
      </Section>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="lg"
            disabled={!enoughDays || needsEvent || create.isPending}
            onClick={() => create.mutate()}
          >
            {plan ? s.update : s.submit}
          </Button>
          {plan && (
            <Button variant="ghost" onClick={onDone}>
              {t.plan.cancel}
            </Button>
          )}
          {(!enoughDays || needsEvent) && (
            <p className="text-sm text-muted-foreground">{enoughDays ? s.pickEvent : s.minDays}</p>
          )}
        </div>
        {create.isError && <p className="text-sm text-destructive">{t.plan.saveFailed}</p>}
        <p className="text-xs text-muted-foreground">{t.plan.disclaimer}</p>
      </div>
    </Card>
  )
}
