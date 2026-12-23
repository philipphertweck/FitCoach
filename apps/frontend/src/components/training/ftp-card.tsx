"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useI18n } from "@/lib/i18n/client"
import { formatDay, useOverview, usePlanUpdate } from "@/lib/training"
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
  const { value, source, estimate, weightKg } = data.ftp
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
  const projected = !!estimate && estimate.rides > 0
  const on =
    estimate &&
    formatDay(estimate.date, locale, { day: "numeric", month: "short", year: "numeric" })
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
      {estimate && on ? (
        <div className="rounded-xl bg-muted/60 p-3 text-sm">
          <p className="font-semibold">{f[projected ? "estimate" : "shown"](estimate.watts)}</p>
          <p className="text-xs text-muted-foreground">
            {projected ? f.estimateHint(estimate.rides) : f.shownHint(on)}
          </p>
          {source === "profile" && (projected || estimate.watts > (value ?? 0)) && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-2 bg-card"
              disabled={save.isPending}
              onClick={() => send(null)}
            >
              {f.useEstimate}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{f.noEstimate}</p>
      )}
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
