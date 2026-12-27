"use client"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented } from "@/components/ui/segmented"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatDay, usePlanUpdate } from "@/lib/training"
import { localDate } from "@/lib/utils"
import type { PlanView, TimeOff } from "@fitcoach/shared"
import { Palmtree, Plus, Thermometer, X } from "lucide-react"
import { type FormEvent, useState } from "react"

const ICONS = { holiday: Palmtree, sick: Thermometer }

/** Holidays and sick days: no training on them, and a careful start afterwards. */
export function TimeOffCard({ plan }: Readonly<{ plan: PlanView }>) {
  const { t, locale } = useI18n()
  const [adding, setAdding] = useState(false)
  const save = usePlanUpdate<{ timeOff: TimeOff[] }>("/training/plan/time-off")
  const today = localDate()
  // The last weeks still shape the plan (careful return), so they stay stored but hidden.
  const stored = plan.timeOff.filter((o) => o.to >= addDays(today, -60))
  const day = (d: string) => formatDay(d, locale, { day: "numeric", month: "short" })
  return (
    <Card data-testid="time-off">
      <h2 className="font-semibold">{t.plan.timeOff.title}</h2>
      <p className="text-xs text-muted-foreground">{t.plan.timeOff.hint}</p>
      <ul className="mt-2 divide-y divide-border">
        {stored
          .filter((o) => o.to >= today)
          .map((o) => {
            const Icon = ICONS[o.kind]
            const range = o.from === o.to ? day(o.from) : `${day(o.from)} – ${day(o.to)}`
            return (
              <li
                key={`${o.kind}${o.from}${o.to}`}
                className="flex items-center gap-3 py-2 text-sm"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1">
                  <span className="font-medium">{t.plan.timeOff[o.kind]}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground">{range}</span>
                </span>
                <button
                  type="button"
                  aria-label={`${t.plan.timeOff.remove}: ${t.plan.timeOff[o.kind]}, ${range}`}
                  disabled={save.isPending}
                  onClick={() => save.mutate({ timeOff: stored.filter((x) => x !== o) })}
                  className="-mr-2 rounded-full p-3 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            )
          })}
      </ul>
      {adding ? (
        <TimeOffForm
          pending={save.isPending}
          onCancel={() => setAdding(false)}
          onSave={(o) =>
            save.mutate({ timeOff: [...stored, o] }, { onSuccess: () => setAdding(false) })
          }
        />
      ) : (
        <Button variant="secondary" size="sm" className="mt-2" onClick={() => setAdding(true)}>
          <Plus /> {t.plan.timeOff.add}
        </Button>
      )}
      {save.isError && <p className="mt-2 text-sm text-destructive">{t.plan.saveFailed}</p>}
    </Card>
  )
}

function TimeOffForm({
  pending,
  onCancel,
  onSave,
}: Readonly<{ pending: boolean; onCancel: () => void; onSave: (o: TimeOff) => void }>) {
  const { t } = useI18n()
  const today = localDate()
  const [kind, setKind] = useState<TimeOff["kind"]>("holiday")
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(addDays(today, 6))
  const valid = from !== "" && to >= from && to < addDays(from, 90)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) onSave({ kind, from, to })
  }
  return (
    <form onSubmit={submit} className="mt-2 space-y-3 rounded-2xl bg-muted/60 p-3">
      <Segmented
        aria-label={t.plan.timeOff.title}
        value={kind}
        onChange={setKind}
        options={(["holiday", "sick"] as const).map((k) => ({
          value: k,
          label: t.plan.timeOff[k],
        }))}
      />
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="off-from">{t.plan.timeOff.from}</Label>
          <Input
            id="off-from"
            type="date"
            className="bg-card"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="off-to">{t.plan.timeOff.to}</Label>
          <Input
            id="off-to"
            type="date"
            className="bg-card"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t.plan.timeOff.after[kind]}</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || pending}>
          {t.plan.timeOff.save}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t.plan.cancel}
        </Button>
      </div>
    </form>
  )
}
