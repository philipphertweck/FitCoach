import type { Dict } from "@/lib/i18n"
import { formatDay, mondayOf } from "@/lib/training"
import { cn, localDate } from "@/lib/utils"
import type { PlanWeek } from "@fitcoach/shared"

/** Load per week as bars, grouped by phase. */
export function PlanTimeline({
  weeks,
  t,
  locale,
}: Readonly<{ weeks: PlanWeek[]; t: Dict; locale: string }>) {
  const current = mondayOf(localDate())
  const top = Math.max(1, ...weeks.map((w) => w.load))
  const phases: { phase: PlanWeek["phase"]; weeks: PlanWeek[] }[] = []
  for (const w of weeks) {
    const last = phases.at(-1)
    if (last?.phase === w.phase) last.weeks.push(w)
    else phases.push({ phase: w.phase, weeks: [w] })
  }
  return (
    // relative: keeps the absolutely placed sr-only texts inside the scroll area
    <div className="relative overflow-x-auto pb-1" data-testid="plan-timeline">
      <ol className="flex min-w-full gap-3">
        {phases.map((p) => (
          <li
            key={p.weeks[0].start}
            className="shrink-0"
            style={{ flexGrow: p.weeks.length, minWidth: Math.max(72, p.weeks.length * 14) }}
          >
            <ol className="flex h-28 items-end gap-1">
              {p.weeks.map((w) => {
                const suffix = w.recovery ? ` · ${t.plan.recoveryWeek}` : ""
                const title = `${t.trends.weekOf} ${formatDay(w.start, locale, { day: "numeric", month: "short" })}: ${t.plan.load} ${w.load}${suffix}`
                return (
                  <li
                    key={w.start}
                    title={title}
                    className="flex h-full min-w-[10px] flex-1 items-end"
                  >
                    <span className="sr-only">{title}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "w-full rounded-t-[4px] bg-primary",
                        w.start !== current && "opacity-35",
                        w.start < current && "opacity-20"
                      )}
                      style={{ height: `${Math.max(3, (w.load / top) * 100)}%` }}
                    />
                  </li>
                )
              })}
            </ol>
            <p className="mt-1.5 border-t-2 border-border pt-1 text-xs font-semibold">
              {t.plan.phase[p.phase]}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}
