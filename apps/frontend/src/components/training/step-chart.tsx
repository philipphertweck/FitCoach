import { cn } from "@/lib/utils"
import type { Step } from "@fitcoach/shared"

/** Steps in the order they are done: repeated blocks alternate work and rest. */
export function expandSteps(steps: Step[]): Step[] {
  const out: Step[] = []
  for (let i = 0; i < steps.length; ) {
    const n = steps[i].repeat ?? 1
    let end = i + 1
    while (n > 1 && steps[end]?.repeat === n) end++
    for (let r = 0; r < n; r++) out.push(...steps.slice(i, end))
    i = end
  }
  return out
}

/** Adds the minute each step starts at: a stable key. */
export function withStart(steps: Step[]): (Step & { start: number })[] {
  let start = 0
  return steps.map((s) => {
    const step = { ...s, start }
    start += s.minutes
    return step
  })
}

const HEIGHT = ["", "25%", "42%", "62%", "82%", "100%"]
const OPACITY = [0, 0.3, 0.45, 0.65, 0.85, 1]

/** Workout profile: width = time, height and strength of colour = intensity zone. */
export function StepChart({
  steps,
  label,
  className,
  bar = "bg-primary",
}: Readonly<{ steps: Step[]; label: string; className?: string; bar?: string }>) {
  // One steady block has no profile to show: a slim bar instead of a big empty box.
  const flat = steps.length === 1
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="step-chart"
      className={cn("flex h-16 items-end gap-[2px]", className, flat && "h-3")}
    >
      {withStart(expandSteps(steps)).map((s) => (
        <div
          key={s.start}
          className={cn("min-w-[2px] rounded-t-[4px]", bar, flat && "rounded-full")}
          style={{
            flexGrow: s.minutes,
            height: flat ? "100%" : HEIGHT[s.zone],
            opacity: OPACITY[s.zone],
          }}
        />
      ))}
    </div>
  )
}
