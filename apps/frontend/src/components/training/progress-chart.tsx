"use client"

import { FITNESS, axis, grid, margin, tooltip } from "@/components/training/charts"
import type { Dict } from "@/lib/i18n"
import { formatDay, formatHours, mondayOf } from "@/lib/training"
import { localDate } from "@/lib/utils"
import type { PlanView, PlanWeek } from "@fitcoach/shared"
import {
  Bar,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

const PLANNED = 0.35

/** Level and, below it on the same weeks, training hours up to the last goal. */
export function ProgressChart({
  plan,
  hours,
  t,
  locale,
}: Readonly<{ plan: PlanView; hours: boolean; t: Dict; locale: string }>) {
  const c = t.plan.timeline
  const current = mondayOf(localDate())
  const goals = plan.events.map((e) => ({ ...e, week: mondayOf(e.date) }))
  const end = goals.at(-1)?.week
  const now = plan.fitnessLevel.current
  // The running week shows today's level: both lines meet there.
  const levelIn = (w: PlanWeek) => (w.start === current ? now : w.level)
  const data = plan.weeks
    .filter((w) => !end || w.start <= end)
    .map((w) => ({
      start: w.start,
      reached: w.start > current ? undefined : levelIn(w),
      expected: w.start < current ? undefined : levelIn(w),
      done: w.doneMinutes / 60,
      planned: (w.minutes - w.doneMinutes) / 60,
    }))
  const short = (d: string) => formatDay(d, locale, { day: "numeric", month: "short" })
  const highest = Math.max(
    now,
    ...plan.weeks.map((w) => w.level),
    ...goals.map((g) => g.targetLevel)
  )
  const step = highest > 25 ? 10 : 5
  const top = Math.ceil((highest * 1.1) / step) * step
  const next = goals.find((g) => g.expectedLevel !== null)
  const summary = [
    `${t.plan.fitnessLevel.now} ${Math.round(now)}`,
    ...(next
      ? [
          `${t.plan.fitnessLevel.atEvent} ${Math.round(next.expectedLevel ?? 0)}`,
          `${t.plan.fitnessLevel.target} ${Math.round(next.targetLevel)}`,
        ]
      : [`${t.plan.fitnessLevel.outlook} ${Math.round(plan.fitnessLevel.outlook)}`]),
  ].join(", ")
  const shared = [
    <XAxis key="x" dataKey="start" tickFormatter={short} minTickGap={32} {...axis} />,
    ...goals.map((g) => (
      <ReferenceLine
        key={`line-${g.date}`}
        x={g.week}
        stroke="hsl(var(--border))"
        strokeWidth={1.5}
      />
    )),
  ]
  const weekOf = (d: unknown) => `${t.trends.weekOf} ${short(String(d))}`
  return (
    <div className="space-y-4">
      <figure data-testid="level-chart">
        <figcaption className="mb-1 text-sm font-medium">{c.level}</figcaption>
        <div role="img" aria-label={summary}>
          <ResponsiveContainer width="100%" height={200}>
            <ComposedChart data={data} margin={{ ...margin, right: 24 }} syncId="plan">
              {grid}
              {shared}
              <YAxis
                width={32}
                domain={[0, top]}
                ticks={Array.from({ length: top / step + 1 }, (_, i) => i * step)}
                {...axis}
              />
              <Tooltip
                {...tooltip}
                labelFormatter={weekOf}
                formatter={(v) => Math.round(Number(v))}
              />
              {/* Invisible: gives the weeks the same width as in the bar chart below. */}
              <Bar dataKey="done" fill="none" tooltipType="none" isAnimationActive={false} />
              <Line
                dataKey="expected"
                name={c.expected}
                stroke={FITNESS}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="reached"
                name={c.reached}
                stroke={FITNESS}
                strokeWidth={2.5}
                dot={{ r: 4, fill: FITNESS, stroke: "hsl(var(--card))", strokeWidth: 2 }}
                isAnimationActive={false}
              />
              {goals.map((g) => (
                <ReferenceDot
                  key={`goal-${g.date}`}
                  x={g.week}
                  y={g.targetLevel}
                  r={5}
                  fill="hsl(var(--foreground))"
                  stroke="hsl(var(--card))"
                  strokeWidth={2}
                  label={{
                    value: `${c.goal} ${Math.round(g.targetLevel)}`,
                    position: "left",
                    fontSize: 12,
                    fontWeight: 600,
                    fill: "hsl(var(--foreground))",
                  }}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="w-4 border-t-2" style={{ borderColor: FITNESS }} /> {c.reached}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed" style={{ borderColor: FITNESS }} />{" "}
            {c.expected}
          </li>
        </ul>
      </figure>
      {hours && (
        <figure data-testid="hours-chart">
          <figcaption className="mb-1 text-sm font-medium">{c.hours}</figcaption>
          <ResponsiveContainer width="100%" height={150}>
            <ComposedChart data={data} margin={{ ...margin, right: 24 }} syncId="plan">
              {grid}
              {shared}
              <YAxis width={32} allowDecimals={false} {...axis} />
              <Tooltip
                {...tooltip}
                cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }}
                labelFormatter={weekOf}
                formatter={(v) => formatHours(Number(v) * 60)}
              />
              <Bar
                dataKey="done"
                name={t.plan.done}
                stackId="h"
                fill="hsl(var(--primary))"
                maxBarSize={24}
                isAnimationActive={false}
              />
              <Bar
                dataKey="planned"
                name={c.planned}
                stackId="h"
                fill="hsl(var(--primary))"
                fillOpacity={PLANNED}
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> {t.plan.done}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary opacity-35" /> {c.planned}
            </li>
          </ul>
        </figure>
      )}
    </div>
  )
}
