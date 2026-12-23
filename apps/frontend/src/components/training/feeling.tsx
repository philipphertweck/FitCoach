"use client"

import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n/client"
import { usePlanUpdate } from "@/lib/training"
import type { Readiness } from "@fitcoach/shared"

/** The athlete's own view of the day; counts more than any measured value. */
export function Feeling({ readiness }: Readonly<{ readiness: Readiness }>) {
  const { t } = useI18n()
  const save = usePlanUpdate<{ feeling: number | null }>("/training/feeling")
  const current = readiness.signals.find((s) => s.key === "feeling")?.value
  return (
    <fieldset disabled={save.isPending}>
      <legend className="mb-2 text-sm font-semibold">{t.plan.feeling.question}</legend>
      <div className="grid grid-cols-3 gap-2">
        {([1, 2, 3] as const).map((f) => (
          <Button
            key={f}
            size="sm"
            className="h-11"
            variant={current === f ? "default" : "secondary"}
            aria-pressed={current === f}
            onClick={() => save.mutate({ feeling: current === f ? null : f })}
          >
            {t.plan.feeling[f]}
          </Button>
        ))}
      </div>
      {save.isError && <p className="mt-2 text-sm text-destructive">{t.plan.saveFailed}</p>}
    </fieldset>
  )
}
