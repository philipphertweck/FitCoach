"use client"

import { Card } from "@/components/ui/card"
import { useI18n } from "@/lib/i18n/client"
import { formatDay } from "@/lib/training"
import { localDate } from "@/lib/utils"
import type { PlanChange } from "@fitcoach/shared"
import { ArrowRight, Sparkles } from "lucide-react"

/** What the latest re-planning changed. */
export function PlanChanges({ changes }: Readonly<{ changes: PlanChange[] }>) {
  const { t, locale } = useI18n()
  const today = localDate()
  const shown = changes.filter((c) => c.date >= today)
  if (shown.length === 0) return null
  const name = (w: PlanChange["after"]) =>
    w ? `${t.plan.type[w.type]}, ${t.plan.minutes(w.minutes)}` : t.plan.restDay
  return (
    <Card data-testid="plan-changes">
      <h2 className="flex items-center gap-2 font-semibold">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        {t.plan.changed.title}
      </h2>
      <p className="text-xs text-muted-foreground">{t.plan.changed.hint}</p>
      <ul className="mt-2 space-y-1.5 text-sm">
        {shown.map((c) => (
          <li key={c.date} className="flex flex-wrap items-center gap-x-2">
            <span className="w-14 shrink-0 font-semibold">
              {formatDay(c.date, locale, { weekday: "short", day: "numeric" })}
            </span>
            <span className="text-muted-foreground line-through">{name(c.before)}</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium">{name(c.after)}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
