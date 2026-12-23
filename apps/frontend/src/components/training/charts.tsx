"use client"

import type { Dict } from "@/lib/i18n"
import { formatClock, formatDay, formatHours } from "@/lib/training"
import type { Analysis } from "@fitcoach/shared"
import type { ReactNode } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" }
export const axis = { tick, axisLine: false, tickLine: false } as const
export const grid = (
  <CartesianGrid stroke="hsl(var(--border))" vertical={false} strokeOpacity={0.6} />
)
export const tooltip = {
  contentStyle: {
    background: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 12,
    fontSize: 12,
  },
  itemStyle: { color: "hsl(var(--popover-foreground))", padding: 0 },
  labelStyle: { color: "hsl(var(--muted-foreground))" },
}
export const margin = { top: 8, right: 8, left: 0, bottom: 0 }

export function Legend({ items }: Readonly<{ items: { label: string; color: string }[] }>) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

const Frame = ({ children }: { children: React.ReactElement }): ReactNode => (
  <ResponsiveContainer width="100%" height={200}>
    {children}
  </ResponsiveContainer>
)

export const FITNESS = "hsl(var(--metric-fitness))"
export const FATIGUE = "hsl(var(--metric-fatigue))"

export function FitnessChart({
  series,
  t,
  locale,
}: Readonly<{ series: Analysis["series"]; t: Dict; locale: string }>) {
  const short = (d: string) => formatDay(d, locale, { day: "numeric", month: "short" })
  return (
    <>
      <Legend
        items={[
          { label: t.analysis.fitnessLine, color: FITNESS },
          { label: t.analysis.fatigueLine, color: FATIGUE },
        ]}
      />
      <Frame>
        <LineChart data={series} margin={margin}>
          {grid}
          <XAxis dataKey="date" tickFormatter={short} minTickGap={48} {...axis} />
          <YAxis width={32} {...axis} />
          <Tooltip
            {...tooltip}
            labelFormatter={(d, rows) => {
              const tsb = (rows?.[0]?.payload as { tsb?: number } | undefined)?.tsb
              const day = short(String(d))
              if (tsb === undefined) return day
              return `${day} · ${t.analysis.form} ${tsb.toLocaleString(locale)}`
            }}
            formatter={(v) => Number(v).toLocaleString(locale)}
          />
          <Line
            dataKey="atl"
            name={t.home.fatigue}
            stroke={FATIGUE}
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="ctl"
            name={t.home.fitness}
            stroke={FITNESS}
            strokeWidth={2.5}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </Frame>
    </>
  )
}

const SPORT_COLORS = {
  run: "hsl(var(--sport-run))",
  ride: "hsl(var(--sport-ride))",
  swim: "hsl(var(--sport-swim))",
  other: "hsl(var(--muted-foreground))",
} as const

export function VolumeChart({
  weeks,
  t,
  locale,
}: Readonly<{ weeks: Analysis["weeks"]; t: Dict; locale: string }>) {
  const sports = (["run", "ride", "swim", "other"] as const).filter((s) =>
    weeks.some((w) => w[s] > 0)
  )
  return (
    <>
      <Legend items={sports.map((s) => ({ label: t.sports[s], color: SPORT_COLORS[s] }))} />
      <Frame>
        <BarChart data={weeks} margin={margin}>
          {grid}
          <XAxis
            dataKey="start"
            tickFormatter={(d) => formatDay(d, locale, { day: "numeric", month: "short" })}
            minTickGap={24}
            {...axis}
          />
          <YAxis width={32} {...axis} />
          <Tooltip
            {...tooltip}
            cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }}
            labelFormatter={(d) =>
              `${t.trends.weekOf} ${formatDay(String(d), locale, { day: "numeric", month: "short" })}`
            }
            formatter={(v) => formatHours(Number(v) * 60)}
          />
          {sports.map((s) => (
            <Bar
              key={s}
              dataKey={s}
              name={t.sports[s]}
              stackId="h"
              fill={SPORT_COLORS[s]}
              stroke="hsl(var(--card))"
              strokeWidth={1}
              maxBarSize={28}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </Frame>
    </>
  )
}

const seconds = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`)
export const POWER_RECENT = "hsl(var(--primary))"
export const POWER_YEAR = "hsl(var(--muted-foreground))"

export function PowerChart({ power, t }: Readonly<{ power: Analysis["power"]; t: Dict }>) {
  const rows = power.year.map((y, i) => ({
    label: seconds(y.seconds),
    year: y.watts,
    recent: power.recent[i].watts,
  }))
  return (
    <>
      <Legend
        items={[
          { label: t.analysis.powerRecent, color: POWER_RECENT },
          { label: t.analysis.powerYear, color: POWER_YEAR },
        ]}
      />
      <Frame>
        <LineChart data={rows} margin={margin}>
          {grid}
          <XAxis dataKey="label" minTickGap={8} {...axis} />
          <YAxis width={36} {...axis} />
          <Tooltip {...tooltip} formatter={(v) => `${v} W`} />
          <Line
            dataKey="year"
            name={t.analysis.powerYear}
            stroke={POWER_YEAR}
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
          <Line
            dataKey="recent"
            name={t.analysis.powerRecent}
            stroke={POWER_RECENT}
            strokeWidth={2.5}
            dot={{ r: 3 }}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      </Frame>
    </>
  )
}

export function EfficiencyChart({
  points,
  t,
  locale,
}: Readonly<{ points: Analysis["efficiency"]["run"]; t: Dict; locale: string }>) {
  return (
    <Frame>
      <LineChart data={points} margin={margin}>
        {grid}
        <XAxis
          dataKey="month"
          tickFormatter={(m) => formatDay(`${m}-01`, locale, { month: "short" })}
          minTickGap={16}
          {...axis}
        />
        <YAxis
          width={40}
          domain={["auto", "auto"]}
          tickFormatter={(v: number) => v.toLocaleString(locale, { maximumFractionDigits: 2 })}
          {...axis}
        />
        <Tooltip
          {...tooltip}
          labelFormatter={(m) => formatDay(`${m}-01`, locale, { month: "long", year: "numeric" })}
          formatter={(v) => Number(v).toLocaleString(locale)}
        />
        <Line
          dataKey="value"
          name={t.analysis.efficiency}
          stroke="hsl(var(--primary))"
          strokeWidth={2.5}
          dot={{ r: 3 }}
          isAnimationActive={false}
        />
      </LineChart>
    </Frame>
  )
}

export const raceName = (meters: number, t: Dict) =>
  ({ 5000: "5 km", 10000: "10 km", 21097.5: t.analysis.halfMarathon, 42195: t.analysis.marathon })[
    meters
  ] ?? `${meters / 1000} km`
export const paceOf = (meters: number, s: number) => `${formatClock(s / (meters / 1000))} /km`
