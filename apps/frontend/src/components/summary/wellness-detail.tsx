"use client"

import { MetricLabel } from "@/components/ui/card"
import { Segmented } from "@/components/ui/segmented"
import { api } from "@/lib/api"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import { GUIDELINES, PERIOD_DAYS, type WellnessMetric, type WellnessPeriod } from "@fitcoach/shared"
import * as Dialog from "@radix-ui/react-dialog"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import {
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts"

interface History {
  unit: string
  points: { date: string; value: number }[]
  today: number | null
  normal: { low: number; high: number } | null
  average: number | null
  trend: "rising" | "falling" | "stable" | null
}
interface Note {
  content: string
  generatedAt: string
  stale: boolean
}
interface NoteResponse {
  hasKey: boolean
  note: Note | null
}

const PERIODS: WellnessPeriod[] = ["7d", "30d", "90d", "1y"]

const label = (m: WellnessMetric, t: Dict) =>
  ({
    sleep: t.home.sleep,
    hrv: t.home.hrv,
    battery: t.home.bodyBattery,
    stress: t.home.stress,
    rhr: t.home.restingHr,
    respiration: t.home.respiration,
    spo2: t.home.spo2,
    calories: t.home.calories,
  })[m]

export function WellnessDetail({
  metric,
  date,
  onClose,
}: Readonly<{ metric: WellnessMetric | null; date: string; onClose: () => void }>) {
  const { t } = useI18n()
  return (
    <Dialog.Root open={metric !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          data-testid="wellness-detail"
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-[20px] bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[560px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:p-5"
        >
          {metric && <Body metric={metric} date={date} />}
          <Dialog.Close
            aria-label={t.detail.close}
            className="absolute right-1.5 top-1.5 rounded-full p-3 text-muted-foreground hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Body({ metric, date }: Readonly<{ metric: WellnessMetric; date: string }>) {
  const { t, lang, locale } = useI18n()
  const qc = useQueryClient()
  const [period, setPeriod] = useState<WellnessPeriod>("30d")
  const params = `metric=${metric}&period=${period}&date=${date}`

  const history = useQuery<History>({
    queryKey: ["wellness-history", metric, period, date],
    queryFn: () => api.get(`/wellness/history?${params}`),
  })
  const noteKey = ["wellness-note", metric, period, date]
  const note = useQuery<NoteResponse>({
    queryKey: noteKey,
    queryFn: () => api.get(`/ai/wellness-note?${params}`),
  })
  const hasPoints = (history.data?.points.length ?? 0) > 0
  const needsNote = !!note.data?.hasKey && hasPoints && (!note.data.note || note.data.note.stale)
  // Generation is a query, not an effect: it runs once per metric+period+date when the note is missing or stale.
  const generated = useQuery({
    queryKey: ["wellness-note-gen", metric, period, date],
    queryFn: async () => {
      const res = await api.post<{ note: Note }>("/ai/wellness-note", {
        metric,
        period,
        date,
        lang,
      })
      qc.setQueryData<NoteResponse>(noteKey, { hasKey: true, note: res.note })
      return res
    },
    enabled: needsNote,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })

  const h = history.data
  const digits = metric === "respiration" || h?.unit === "h" ? 1 : 0
  const fmt = (v: number) =>
    v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits })
  const unit = h?.unit && h.unit !== "score" ? h.unit : ""
  const color = `hsl(var(--metric-${metric}))`
  const trendText = h?.trend ? t.detail[h.trend] : "—"
  const shortDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" })

  return (
    <div className="space-y-3">
      <div>
        <Dialog.Title asChild>
          <MetricLabel color={metric}>{label(metric, t)}</MetricLabel>
        </Dialog.Title>
        <p className="mt-1 text-3xl font-extrabold tabular-nums tracking-tight">
          {h?.today == null ? "—" : fmt(h.today)}
          <small className="ml-1 text-xs font-semibold text-muted-foreground">
            {[unit, t.detail.today].filter(Boolean).join(" ")}
          </small>
        </p>
      </div>

      <Segmented
        aria-label={t.detail.periodLabel}
        value={period}
        onChange={setPeriod}
        options={PERIODS.map((p) => ({ value: p, label: t.detail.periods[p] }))}
        className="w-full [&>button]:flex-1"
      />

      {h && !hasPoints ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t.detail.noData}</p>
      ) : (
        <div className="h-[160px]" aria-hidden="true">
          {h && <DetailChart metric={metric} history={h} color={color} shortDate={shortDate} />}
        </div>
      )}

      {hasPoints && h && (
        <div className="grid grid-cols-3 gap-2">
          <Stat
            value={h.average == null ? "—" : fmt(h.average)}
            label={t.detail.average(PERIOD_DAYS[period])}
          />
          <Stat
            value={h.normal ? `${fmt(h.normal.low)}–${fmt(h.normal.high)}` : "—"}
            label={t.detail.normal}
          />
          <Stat value={trendText} label={t.detail.trend} />
        </div>
      )}

      <GuidelineInfo metric={metric} fmt={fmt} />

      {hasPoints && note.data && (
        <div className="rounded-xl bg-metric-coach/10 p-3 text-sm leading-relaxed">
          <MetricLabel color="coach">{t.detail.coach(t.detail.periods[period])}</MetricLabel>
          <div className="mt-1">
            <NoteText
              data={note.data}
              failed={generated.isError}
              writing={needsNote && note.data.note?.stale !== true}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function DetailChart({
  metric,
  history: h,
  color,
  shortDate,
}: Readonly<{
  metric: WellnessMetric
  history: History
  color: string
  shortDate: (d: string) => string
}>) {
  const guide = GUIDELINES[metric]
  const lines = guide?.band ? [guide.low, guide.high] : []
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={h.points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <XAxis
          dataKey="date"
          tickFormatter={shortDate}
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
          minTickGap={40}
          tickLine={false}
          axisLine={false}
        />
        <YAxis domain={["auto", "auto"]} hide />
        {h.normal && (
          <ReferenceArea
            y1={h.normal.low}
            y2={h.normal.high}
            fill={color}
            fillOpacity={0.12}
            stroke="none"
          />
        )}
        {lines.map((y) => (
          <ReferenceLine
            key={y}
            y={y}
            stroke="hsl(var(--muted-foreground))"
            strokeDasharray="4 4"
            ifOverflow="extendDomain"
          />
        ))}
        <Line
          dataKey="value"
          stroke={color}
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

function GuidelineInfo({
  metric,
  fmt,
}: Readonly<{ metric: WellnessMetric; fmt: (v: number) => string }>) {
  const { t } = useI18n()
  const guide = GUIDELINES[metric]
  const text = t.detail.guide[metric]
  if (!guide || !text) return null
  const range =
    guide.low != null && guide.high != null ? `${fmt(guide.low)}–${fmt(guide.high)}` : ""
  return (
    <div data-testid="guideline" className="rounded-xl bg-muted/50 p-3 text-xs leading-relaxed">
      <p className="font-semibold">{t.detail.guideline}</p>
      <p className="text-muted-foreground">{text(range)}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-muted-foreground">
          {t.detail.sources(guide.sources.length)}
        </summary>
        <ul className="mt-1 space-y-1">
          {guide.sources.map((s) => (
            <li key={s.url}>
              <a
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                title={s.title}
                className="underline"
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

function NoteText({
  data,
  failed,
  writing,
}: Readonly<{ data: NoteResponse; failed: boolean; writing: boolean }>) {
  const { t } = useI18n()
  if (!data.hasKey)
    return (
      <p>
        {t.coach.addKeyIn}{" "}
        <Link href="/settings" className="font-medium underline">
          {t.nav.settings}
        </Link>
      </p>
    )
  if (failed) return <p className="text-destructive">{t.detail.failed}</p>
  if (writing) return <p className="text-muted-foreground">{t.detail.writing}</p>
  return <p>{data.note?.content}</p>
}

function Stat({ value, label }: Readonly<{ value: string; label: string }>) {
  return (
    <div className="rounded-xl bg-muted/60 px-2.5 py-2">
      <b className="block text-[15px] tabular-nums">{value}</b>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  )
}
