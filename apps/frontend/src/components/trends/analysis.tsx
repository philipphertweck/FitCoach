"use client"

import {
  EfficiencyChart,
  FitnessChart,
  PowerChart,
  VolumeChart,
  paceOf,
  raceName,
} from "@/components/training/charts"
import { SourceLinks } from "@/components/training/workout-dialog"
import { Card } from "@/components/ui/card"
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { useI18n } from "@/lib/i18n/client"
import { formatClock } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { Analysis, TrainingSource } from "@fitcoach/shared"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { type ReactNode, useState } from "react"

export function useAnalysis() {
  const date = localDate()
  return useQuery<Analysis>({
    queryKey: ["analysis", date],
    queryFn: () => api.get(`/training/analysis?date=${date}`),
  })
}

/** Heading across the chart grid. */
export function SectionTitle({ children }: Readonly<{ children: ReactNode }>) {
  return <h2 className="px-1 pt-3 text-lg font-bold tracking-tight lg:col-span-2">{children}</h2>
}

function Panel({
  title,
  hint,
  action,
  wide,
  sources,
  empty,
  children,
}: Readonly<{
  title: string
  hint?: ReactNode
  action?: ReactNode
  wide?: boolean
  sources?: TrainingSource[]
  /** Shows the "no data" text instead of the content. */
  empty?: boolean
  children: ReactNode
}>) {
  const { t } = useI18n()
  return (
    <Card data-testid="analysis-panel" className={cn(wide && "lg:col-span-2")}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {empty ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t.analysis.noData}</p>
      ) : (
        children
      )}
      {sources && (
        <details className="mt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer">{t.plan.sources}</summary>
          <div className="mt-1">
            <SourceLinks keys={sources} />
          </div>
        </details>
      )}
    </Card>
  )
}

function Intensity({ d }: Readonly<{ d: NonNullable<Analysis["distribution"]> }>) {
  const { t } = useI18n()
  const parts = [
    { key: "low", value: d.low, opacity: 0.35 },
    { key: "moderate", value: d.moderate, opacity: 0.65 },
    { key: "high", value: d.high, opacity: 1 },
  ] as const
  return (
    <>
      <div className="flex h-5 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
        {parts.map((p) => (
          <div
            key={p.key}
            className="bg-primary"
            style={{ width: `${p.value}%`, opacity: p.opacity }}
          />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {parts.map((p) => (
          <div key={p.key} className="rounded-xl bg-muted/60 px-3 py-2">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className="h-2.5 w-2.5 rounded-full bg-primary"
                style={{ opacity: p.opacity }}
              />
              {t.analysis[p.key]}
            </dt>
            <dd className="text-xl font-bold tabular-nums">{p.value} %</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm">
        {d.low >= 70 ? t.analysis.intensityOk : t.analysis.intensityHard}
      </p>
    </>
  )
}

function Thresholds({ a }: Readonly<{ a: Analysis }>) {
  const { t, locale } = useI18n()
  const h = a.thresholds
  const perKg =
    h.ftp && a.weightKg
      ? ` · ${(h.ftp.value / a.weightKg).toLocaleString(locale, { maximumFractionDigits: 1 })} W/kg`
      : ""
  const rows = [
    { label: t.analysis.ftp, v: h.ftp, text: h.ftp && `${h.ftp.value} W${perKg}` },
    {
      label: t.analysis.runPace,
      v: h.runPace,
      text: h.runPace && `${formatClock(h.runPace.value)} /km`,
    },
    {
      label: t.analysis.swimPace,
      v: h.swimPace,
      text: h.swimPace && `${formatClock(h.swimPace.value)} /100 m`,
    },
    {
      label: t.analysis.thresholdHr,
      v: h.thresholdHeartRate,
      text: h.thresholdHeartRate && `${h.thresholdHeartRate.value} bpm`,
    },
    {
      label: t.analysis.maxHr,
      v: h.maxHeartRate,
      text: h.maxHeartRate && `${h.maxHeartRate.value} bpm`,
    },
  ]
  return (
    <dl className="divide-y divide-border">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3 py-2 text-sm">
          <dt>{r.label}</dt>
          <dd className="text-right font-semibold tabular-nums">
            {r.text ?? "—"}
            {r.v && (
              <span className="block text-xs font-normal text-muted-foreground">
                {r.v.source === "profile" ? t.analysis.own : t.analysis.estimated}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function AnalysisPanels() {
  const { t, locale } = useI18n()
  const { data: a, isError } = useAnalysis()
  const [period, setPeriod] = useState<"90" | "365">("90")
  const [sport, setSport] = useState<"run" | "ride">("run")
  if (isError)
    return (
      <Card role="alert" className="text-sm text-muted-foreground lg:col-span-2">
        {t.analysis.loadFailed}
      </Card>
    )
  if (!a) return <Skeleton className="h-72 w-full rounded-[20px] lg:col-span-2" />
  const ramp =
    a.ramp === null
      ? undefined
      : t.analysis.rampUp(a.ramp.toLocaleString(locale, { signDisplay: "always" }))
  const hasPower = a.power.year.some((p) => p.watts)
  return (
    <>
      <SectionTitle>{t.trends.sections.load}</SectionTitle>
      <Panel
        title={t.analysis.fitness}
        hint={ramp}
        wide
        sources={["model"]}
        empty={a.series.length < 7}
        action={
          <Segmented
            aria-label={t.analysis.period}
            value={period}
            onChange={setPeriod}
            options={(["90", "365"] as const).map((p) => ({
              value: p,
              label: t.analysis.periods[p],
            }))}
          />
        }
      >
        <FitnessChart series={a.series.slice(-Number(period))} t={t} locale={locale} />
      </Panel>
      <Panel title={t.analysis.volume} empty={a.weeks.every((w) => w.load === 0)}>
        <VolumeChart weeks={a.weeks} t={t} locale={locale} />
      </Panel>
      <Panel
        title={t.analysis.intensity}
        hint={t.analysis.intensityHint}
        sources={["intensity"]}
        empty={!a.distribution}
      >
        {a.distribution && <Intensity d={a.distribution} />}
      </Panel>
      <SectionTitle>{t.trends.sections.performance}</SectionTitle>
      <Panel
        title={t.analysis.thresholds}
        sources={["ftp"]}
        hint={
          <>
            {t.analysis.thresholdHint}{" "}
            <Link href="/settings" className="underline">
              {t.nav.settings}
            </Link>
          </>
        }
      >
        <Thresholds a={a} />
      </Panel>
      <Panel
        title={t.analysis.predictions}
        hint={t.analysis.predictionsHint}
        empty={a.predictions.length === 0}
      >
        <dl className="divide-y divide-border">
          {a.predictions.map((p) => (
            <div
              key={p.meters}
              className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
            >
              <dt>{raceName(p.meters, t)}</dt>
              <dd className="text-right">
                <span className="text-lg font-bold tabular-nums">{formatClock(p.seconds)}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">
                  {paceOf(p.meters, p.seconds)}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Panel>
      {hasPower && (
        <Panel title={t.analysis.power}>
          <PowerChart power={a.power} t={t} />
        </Panel>
      )}
      <Panel
        title={t.analysis.efficiency}
        hint={t.analysis.efficiencyHint}
        wide={!hasPower}
        empty={a.efficiency[sport].length < 2}
        action={
          <Segmented
            aria-label={t.plan.setup.sport}
            value={sport}
            onChange={setSport}
            options={(["run", "ride"] as const).map((s) => ({ value: s, label: t.sports[s] }))}
          />
        }
      >
        <EfficiencyChart points={a.efficiency[sport]} t={t} locale={locale} />
      </Panel>
    </>
  )
}
