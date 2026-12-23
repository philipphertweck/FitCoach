"use client"

import type { Dict } from "@/lib/i18n"
import { addDays, formatDay, formatHours, mondayOf, upcomingEvents } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { PlanView, PlanWeek } from "@fitcoach/shared"
import { Flag } from "lucide-react"
import { useState } from "react"

/** Hours per week up to the last goal, grouped by phase, with the events marked. */
export function PlanTimeline({
  plan,
  t,
  locale,
}: Readonly<{ plan: PlanView; t: Dict; locale: string }>) {
  const { weeks, events } = plan
  const c = t.plan.timeline
  const current = mondayOf(localDate())
  const [selected, setSelected] = useState(current)
  const top = Math.max(60, ...weeks.map((w) => w.minutes))
  const phases: { phase: PlanWeek["phase"]; weeks: PlanWeek[] }[] = []
  for (const w of weeks) {
    const last = phases.at(-1)
    if (last?.phase === w.phase) last.weeks.push(w)
    else phases.push({ phase: w.phase, weeks: [w] })
  }
  const racesIn = (start: string) =>
    events.filter((e) => e.date >= start && e.date < addDays(start, 7)).map((e) => e.name)
  const describe = (w: PlanWeek) =>
    [
      `${t.trends.weekOf} ${formatDay(w.start, locale, { day: "numeric", month: "short" })}: ${formatHours(w.minutes, locale)}`,
      w.doneMinutes > 0 && w.start === current && c.done(formatHours(w.doneMinutes, locale)),
      w.recovery ? t.plan.recoveryWeek : t.plan.phase[w.phase],
      `${t.plan.load} ${w.load}`,
      ...racesIn(w.start),
    ]
      .filter(Boolean)
      .join(" · ")
  const shown = weeks.find((w) => w.start === selected) ?? weeks.find((w) => w.start >= current)

  const next = upcomingEvents(plan)[0]
  const ahead = weeks.filter((w) => w.start >= current && (!next || w.start <= next.date))
  const left = ahead.reduce((sum, w) => sum + w.minutes - w.doneMinutes, 0)
  const perWeek = ahead.reduce((sum, w) => sum + w.minutes, 0) / Math.max(1, ahead.length)
  return (
    <div className="space-y-3">
      {ahead.length > 0 && (
        <p data-testid="hours-left" className="text-sm">
          {c.left(
            formatHours(left, locale),
            next?.name ?? null,
            ahead.length,
            formatHours(perWeek, locale)
          )}
        </p>
      )}
      {/* relative: keeps the absolutely placed sr-only texts inside the scroll area */}
      <div className="relative overflow-x-auto pb-1" data-testid="plan-timeline">
        <ol className="flex min-w-full gap-3">
          {phases.map((p) => (
            <li
              key={p.weeks[0].start}
              className="shrink-0"
              style={{ flexGrow: p.weeks.length, minWidth: Math.max(72, p.weeks.length * 16) }}
            >
              <ol className="flex h-36 gap-0.5">
                {p.weeks.map((w) => (
                  <li key={w.start} className="min-w-[12px] flex-1">
                    <button
                      type="button"
                      aria-label={describe(w)}
                      aria-pressed={w.start === shown?.start}
                      onClick={() => setSelected(w.start)}
                      onMouseEnter={() => setSelected(w.start)}
                      onFocus={() => setSelected(w.start)}
                      className={cn(
                        "flex h-full w-full flex-col justify-end rounded-lg px-px pb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        w.start === shown?.start && "bg-muted"
                      )}
                    >
                      {racesIn(w.start).length > 0 && (
                        <Flag
                          className="mx-auto mb-1 h-3.5 w-3.5 shrink-0 text-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <Bar minutes={w.minutes - w.doneMinutes} top={top} className="opacity-35" />
                      <Bar
                        minutes={w.doneMinutes}
                        top={top}
                        className={cn(w.minutes > w.doneMinutes && "mt-0.5 rounded-none")}
                      />
                    </button>
                  </li>
                ))}
              </ol>
              <p className="mt-1.5 border-t-2 border-border pt-1 text-xs font-semibold">
                {t.plan.phase[p.phase]}
              </p>
            </li>
          ))}
        </ol>
      </div>
      {shown && (
        <output data-testid="week-details" className="block text-sm font-medium">
          {describe(shown)}
        </output>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> {t.plan.done}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-primary opacity-35" /> {c.planned}
        </li>
        {events.length > 0 && (
          <li className="flex items-center gap-1.5">
            <Flag className="h-3 w-3" aria-hidden="true" /> {t.plan.goal.event}
          </li>
        )}
      </ul>
    </div>
  )
}

function Bar({
  minutes,
  top,
  className,
}: Readonly<{ minutes: number; top: number; className?: string }>) {
  if (minutes <= 0) return null
  return (
    <span
      aria-hidden="true"
      className={cn("block min-h-[3px] w-full rounded-t-[4px] bg-primary", className)}
      // 80 %: leaves room for the flag above the tallest bar
      style={{ height: `${(minutes / top) * 80}%` }}
    />
  )
}
