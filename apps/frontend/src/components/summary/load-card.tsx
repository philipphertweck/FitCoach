"use client"

import { FormScale, formLabel } from "@/components/summary/form-scale"
import { Card, MetricLabel } from "@/components/ui/card"
import { useI18n } from "@/lib/i18n/client"

export interface TrainingLoad {
  atl: number
  ctl: number
  tsb: number
}

/** Form with the two values it comes from. */
export function LoadCard({ load }: Readonly<{ load: TrainingLoad | undefined }>) {
  const { t, locale } = useI18n()
  const parts = [
    { label: t.home.fitness, color: "fitness", value: load?.ctl, caption: t.home.load42 },
    { label: t.home.fatigue, color: "fatigue", value: load?.atl, caption: t.home.load7 },
  ] as const
  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <MetricLabel color="form">{t.home.form}</MetricLabel>
        {load && <span className="text-sm font-semibold">{formLabel(load.tsb, t)}</span>}
      </div>
      <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight">
        {load?.tsb.toLocaleString(locale) ?? "—"}
      </p>
      <div className="mt-3">
        <FormScale tsb={load?.tsb ?? 0} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3">
        {parts.map((p) => (
          <div key={p.color}>
            <MetricLabel color={p.color}>{p.label}</MetricLabel>
            <p className="text-2xl font-bold tabular-nums">
              {p.value?.toLocaleString(locale) ?? "—"}
            </p>
            <p className="text-xs text-muted-foreground">{p.caption}</p>
          </div>
        ))}
      </div>
    </Card>
  )
}
