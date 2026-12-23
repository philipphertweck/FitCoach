"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useI18n } from "@/lib/i18n/client"
import { formatDay, useOverview, usePlanUpdate } from "@/lib/training"
import type { Overview } from "@fitcoach/shared"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

/** The FTP every power target is based on: own value, and what recent training says. */
export function FtpCard() {
  const { t, locale } = useI18n()
  const f = t.plan.ftp
  const qc = useQueryClient()
  const { data } = useOverview()
  const [text, setText] = useState("")
  const save = usePlanUpdate<{ watts: number | null }>("/training/ftp")
  if (!data) return null
  const { value, source, weightKg } = data.ftp
  const watts = Number(text)
  const valid = Number.isInteger(watts) && watts >= 50 && watts <= 600
  const send = (w: number | null) =>
    save.mutate(
      { watts: w },
      {
        onSuccess: () => {
          setText("")
          void qc.invalidateQueries({ queryKey: ["profile"] })
        },
      }
    )
  const perKg =
    value && weightKg
      ? (value / weightKg).toLocaleString(locale, { maximumFractionDigits: 1 })
      : null
  return (
    <div data-testid="ftp-card" className="space-y-3">
      <p>
        <b className="text-2xl font-bold tabular-nums tracking-tight">
          {value ? `${value} W` : "–"}
        </b>{" "}
        <span className="text-sm text-muted-foreground">
          {[perKg && `${perKg} W/kg`, source && f.source[source]].filter(Boolean).join(" · ")}
        </span>
      </p>
      <Estimate ftp={data.ftp} disabled={save.isPending} onUse={() => send(null)} />
      <div className="space-y-1">
        <Label htmlFor="ftp-watts">{f.own}</Label>
        <div className="flex gap-2">
          <Input
            id="ftp-watts"
            type="number"
            inputMode="numeric"
            min={50}
            max={600}
            placeholder={value?.toString()}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!valid || save.isPending}
            onClick={() => send(watts)}
          >
            {f.save}
          </Button>
        </div>
      </div>
      {save.isError && <p className="text-sm text-destructive">{t.plan.saveFailed}</p>}
    </div>
  )
}

/** What recent training says; offered for use unless it is only a lower limit. */
function Estimate({
  ftp: { value, source, estimate },
  disabled,
  onUse,
}: Readonly<{ ftp: Overview["ftp"]; disabled: boolean; onUse: () => void }>) {
  const { t, locale } = useI18n()
  const f = t.plan.ftp
  if (!estimate) return <p className="text-sm text-muted-foreground">{f.noEstimate}</p>
  const { watts, date, rides } = estimate
  const projected = rides > 0
  const on = formatDay(date, locale, { day: "numeric", month: "short", year: "numeric" })
  return (
    <div className="rounded-xl bg-muted/60 p-3 text-sm">
      <p className="font-semibold">{projected ? f.estimate(watts) : f.shown(watts)}</p>
      <p className="text-xs text-muted-foreground">
        {projected ? f.estimateHint(rides) : f.shownHint(on)}
      </p>
      {source === "profile" && (projected || watts > (value ?? 0)) && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="mt-2 bg-card"
          disabled={disabled}
          onClick={onUse}
        >
          {f.useEstimate}
        </Button>
      )}
    </div>
  )
}
