"use client"

import { Card, MetricLabel } from "@/components/ui/card"
import type { Dict } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/client"
import type { WellnessMetric } from "@fitcoach/shared"
import type { ComponentProps, ReactNode } from "react"

export interface WellnessDay {
  date: string
  sleepScore: number | null
  sleepSeconds: number | null
  deepSleepSeconds: number | null
  remSleepSeconds: number | null
  lightSleepSeconds: number | null
  awakeSeconds: number | null
  hrvLastNight: number | null
  hrvWeeklyAvg: number | null
  hrvStatus: string | null
  bodyBatteryCharged: number | null
  bodyBatteryCurrent: number | null
  stressAvg: number | null
  caloriesTotal: number | null
  caloriesActive: number | null
  caloriesResting: number | null
  bodyBatteryAtWake?: number | null
  restingHeartRate?: number | null
  respirationAvg?: number | null
  spo2Avg?: number | null
}
export type Normal = { low: number; high: number } | null
export interface WellnessData {
  today: WellnessDay | null
  days: WellnessDay[]
  normals?: Partial<Record<WellnessMetric, Normal>>
}

type Color = ComponentProps<typeof MetricLabel>["color"]

const hm = (s: number) => `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`
// Garmin's sleep score bands.
function sleepLabel(n: number, t: Dict): string {
  if (n >= 90) return t.home.sleepExcellent
  if (n >= 80) return t.home.sleepGood
  if (n >= 60) return t.home.sleepFair
  return t.home.sleepPoor
}
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()

// No sleep score (spec Fallbacks): show duration + stages instead.
function sleepTile(w: WellnessDay | null, t: Dict) {
  const duration = w?.sleepSeconds == null ? undefined : hm(w.sleepSeconds)
  if (w?.sleepScore == null) return { value: duration ?? null, caption: t.home.duration }
  return { value: w.sleepScore, unit: sleepLabel(w.sleepScore, t), caption: duration }
}

/** Today's value against the personal normal range; undefined when either is missing. */
function deviation(
  value: number | null | undefined,
  normal: Normal | undefined,
  fmt: (n: number) => string,
  t: Dict
): string | undefined {
  if (value == null || !normal) return undefined
  if (value > normal.high) return t.home.aboveNormal(fmt(value - normal.high))
  if (value < normal.low) return t.home.belowNormal(fmt(normal.low - value))
  return t.home.inNormal
}

function Tile({
  id,
  onOpen,
  label,
  color,
  value,
  unit,
  caption,
  className,
  children,
}: Readonly<{
  id: WellnessMetric
  onOpen: (id: WellnessMetric) => void
  label: string
  color: Color
  value: ReactNode | null | undefined
  unit?: string
  caption?: string
  className?: string
  children?: ReactNode
}>) {
  const { t } = useI18n()
  const has = value !== null && value !== undefined
  const reading = [String(value), unit].filter(Boolean).join(" ")
  // Screen readers get the caption too: the deviation from normal is the tile's main message.
  const spoken = has ? [reading, caption].filter(Boolean).join(", ") : t.home.noData
  return (
    <button
      type="button"
      data-testid={`tile-${id}`}
      aria-label={`${label}: ${spoken}`}
      onClick={() => onOpen(id)}
      className={`rounded-[20px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className ?? ""}`}
    >
      <Card className="h-full transition-colors hover:bg-muted/40">
        <MetricLabel color={color}>{label}</MetricLabel>
        <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight">
          {has ? value : "—"}
          {has && unit && (
            <small className="ml-1 text-xs font-semibold text-muted-foreground">{unit}</small>
          )}
        </p>
        <p className="text-xs text-muted-foreground">{has ? caption : t.home.noData}</p>
        {has && children}
      </Card>
    </button>
  )
}

function Bar({ parts }: Readonly<{ parts: { n: number; className: string }[] }>) {
  return (
    <div className="mt-2 flex h-2 overflow-hidden rounded" aria-hidden="true">
      {parts.map((p) => (
        <span key={p.className} style={{ flex: p.n }} className={p.className} />
      ))}
    </div>
  )
}

function Spark({ values, className }: Readonly<{ values: number[]; className: string }>) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const range = Math.max(...values) - min || 1
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${20 - ((v - min) / range) * 18}`)
    .join(" ")
  return (
    <svg
      viewBox="0 0 100 22"
      preserveAspectRatio="none"
      className={`mt-2 h-[22px] w-full ${className}`}
      aria-hidden="true"
    >
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export function RecoveryTiles({
  data,
  loading,
  importing = false,
  onOpen,
}: Readonly<{
  data: WellnessData | undefined
  loading: boolean
  importing?: boolean
  onOpen: (metric: WellnessMetric) => void
}>) {
  const { t: dict, locale } = useI18n()
  if (loading || importing)
    return (
      <div>
        {importing && <p className="pb-2 text-sm text-muted-foreground">{dict.home.importing}</p>}
        <div data-testid="recovery-skeleton" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {["a", "b", "c", "d", "e", "f", "g", "h"].map((k) => (
            <Card key={k} className="h-[120px] animate-pulse" />
          ))}
        </div>
      </div>
    )
  const t = data?.today ?? null
  const n = (v: number) => v.toLocaleString(locale)
  const n1 = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1 })
  const int = (v: number) => Math.round(v).toLocaleString(locale)
  const normals = data?.normals ?? {}
  const sleepCaption = (dev: string | undefined) =>
    [dict.home.duringSleep, dev].filter(Boolean).join(" · ")
  const hrv = (data?.days ?? []).flatMap((d) => (d.hrvLastNight === null ? [] : [d.hrvLastNight]))
  const stages = (
    t
      ? [
          { n: t.deepSleepSeconds ?? 0, className: "bg-stage-deep" },
          { n: t.remSleepSeconds ?? 0, className: "bg-stage-rem" },
          { n: t.lightSleepSeconds ?? 0, className: "bg-stage-light" },
          { n: t.awakeSeconds ?? 0, className: "bg-stage-awake" },
        ]
      : []
  ).filter((s) => s.n > 0)
  const cal = t?.caloriesTotal
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile
        id="sleep"
        onOpen={onOpen}
        label={dict.home.sleep}
        color="sleep"
        {...sleepTile(t, dict)}
      >
        {stages.length > 0 && <Bar parts={stages} />}
      </Tile>
      <Tile
        id="hrv"
        onOpen={onOpen}
        label={dict.home.hrv}
        color="hrv"
        value={t?.hrvLastNight}
        unit="ms"
        caption={[
          t?.hrvStatus &&
            ((dict.home.hrvStatus as Record<string, string>)[t.hrvStatus] ?? cap(t.hrvStatus)),
          t?.hrvWeeklyAvg != null && dict.home.sevenDayAvg(t.hrvWeeklyAvg),
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <Spark values={hrv} className="text-metric-hrv" />
      </Tile>
      <Tile
        id="battery"
        onOpen={onOpen}
        label={dict.home.bodyBattery}
        color="battery"
        value={t?.bodyBatteryCurrent}
        unit="/100"
        caption={
          t?.bodyBatteryCharged != null
            ? dict.home.chargedOvernight(t.bodyBatteryCharged)
            : dict.home.current
        }
      />
      <Tile
        id="stress"
        onOpen={onOpen}
        label={dict.home.stress}
        color="stress"
        value={t?.stressAvg}
        caption={dict.home.todaysAverage}
      />
      <Tile
        id="rhr"
        onOpen={onOpen}
        label={dict.home.restingHr}
        color="rhr"
        value={t?.restingHeartRate}
        unit="bpm"
        caption={deviation(t?.restingHeartRate, normals.rhr, int, dict)}
      />
      <Tile
        id="respiration"
        onOpen={onOpen}
        label={dict.home.respiration}
        color="respiration"
        value={t?.respirationAvg == null ? t?.respirationAvg : n1(t.respirationAvg)}
        unit="/min"
        caption={sleepCaption(deviation(t?.respirationAvg, normals.respiration, n1, dict))}
      />
      <Tile
        id="spo2"
        onOpen={onOpen}
        label={dict.home.spo2}
        color="spo2"
        value={t?.spo2Avg}
        unit="%"
        caption={sleepCaption(deviation(t?.spo2Avg, normals.spo2, int, dict))}
      />
      <Tile
        id="calories"
        onOpen={onOpen}
        label={dict.home.calories}
        color="calories"
        value={cal == null ? cal : n(cal)}
        unit="kcal"
        caption={
          t?.caloriesActive != null && t.caloriesResting != null
            ? dict.home.caloriesSplit(n(t.caloriesActive), n(t.caloriesResting))
            : undefined
        }
      >
        {t?.caloriesActive != null && t.caloriesResting != null && (
          <Bar
            parts={[
              { n: t.caloriesActive, className: "bg-metric-calories" },
              { n: t.caloriesResting, className: "bg-metric-calories/30" },
            ]}
          />
        )}
      </Tile>
    </div>
  )
}
