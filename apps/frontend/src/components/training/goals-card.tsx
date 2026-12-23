import { EventLine } from "@/components/training/today-card"
import { Card } from "@/components/ui/card"
import type { Dict } from "@/lib/i18n"
import { formatHours, upcomingEvents } from "@/lib/training"
import { cn } from "@/lib/utils"
import type { PlanGoalEvent, PlanView } from "@fitcoach/shared"
import { Check } from "lucide-react"

/** Level now, where the plan leads by the next goal, and what that goal asks for. */
export function LevelCard({
  plan,
  t,
  locale,
}: Readonly<{ plan: PlanView; t: Dict; locale: string }>) {
  const l = t.plan.fitnessLevel
  const { current, outlook } = plan.fitnessLevel
  const next = upcomingEvents(plan)[0]
  const expected = next?.expectedLevel ?? outlook
  const target = next?.targetLevel
  // The goal sits near the end of the bar: on the full scale most riders would see an empty one.
  const scale = Math.max(1, current, expected, target ?? 0) * 1.1
  const at = (level: number) => `${(level / scale) * 100}%`
  const num = (n: number) => Math.round(n).toLocaleString(locale)
  const hours = plan.availability.reduce((a, b) => a + b, 0)
  const short = target !== undefined && Math.round(expected) < Math.round(target)
  const verdict = (e: PlanGoalEvent) => {
    if (!short) return l.onTrack(e.name)
    const [reached, wanted] = [num(expected), num(e.targetLevel)]
    // Enough free hours: then the time until the event is the limit.
    if (hours >= e.targetHours * 60) return l.shortTime(reached, wanted)
    return l.short(formatHours(hours), reached, wanted, formatHours(e.targetHours * 60))
  }
  return (
    <Card data-testid="level-card" className="space-y-3">
      <h2 className="font-semibold">{l.title}</h2>
      <dl className="flex gap-6">
        {[
          { label: l.now, value: current },
          { label: next ? l.atEvent : l.outlook, value: expected },
          ...(target === undefined ? [] : [{ label: l.target, value: target }]),
        ].map((x) => (
          <div key={x.label} className="flex flex-col-reverse justify-end">
            <dt className="text-xs text-muted-foreground">{x.label}</dt>
            <dd className="text-2xl font-bold tabular-nums tracking-tight">{num(x.value)}</dd>
          </div>
        ))}
      </dl>
      <div aria-hidden="true" className="relative h-3 rounded-full bg-muted">
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-primary/35"
          style={{ width: at(Math.max(expected, current)) }}
        />
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: at(current) }}
        />
        {target !== undefined && (
          <span
            className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
            style={{ left: at(target) }}
          />
        )}
      </div>
      {next && <p className="text-sm">{verdict(next)}</p>}
      <p className="text-xs text-muted-foreground">{l.hint}</p>
    </Card>
  )
}

/** All goals in order, the ones that are over ticked off. */
export function GoalsCard({
  plan,
  t,
  locale,
}: Readonly<{ plan: PlanView; t: Dict; locale: string }>) {
  if (plan.events.length === 0)
    return (
      <Card>
        <p className="font-semibold">{t.plan.goal[plan.goal]}</p>
        <p className="text-xs text-muted-foreground">{t.plan.goalHint[plan.goal]}</p>
      </Card>
    )
  return (
    <Card data-testid="goals-card">
      <h2 className="font-semibold">{t.plan.goals}</h2>
      <ol className="divide-y divide-border">
        {plan.events.map((e) => {
          const over = e.expectedLevel === null
          return (
            <li key={e.date} className={cn("py-3 last:pb-0", over && "opacity-60")}>
              <EventLine event={e} t={t} />
              <p className="mt-1 flex items-center gap-1 pl-8 text-xs text-muted-foreground">
                {over && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                {over
                  ? t.plan.done
                  : `${t.plan.fitnessLevel.target} ${Math.round(e.targetLevel).toLocaleString(locale)} · ${t.plan.fitnessLevel.duration(formatHours(e.hours * 60))}`}
              </p>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
