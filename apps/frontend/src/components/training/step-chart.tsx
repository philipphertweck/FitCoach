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

const HEIGHT = ["", "25%", "42%", "62%", "82%", "100%"]
const OPACITY = [0, 0.3, 0.45, 0.65, 0.85, 1]

/** Workout profile: width = time, height and strength of colour = intensity zone. */
export function StepChart({
  steps,
  label,
  className,
}: Readonly<{ steps: Step[]; label: string; className?: string }>) {
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="step-chart"
      className={cn("flex h-16 items-end gap-[2px]", className)}
    >
      {expandSteps(steps).map((s, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static list, order is identity
          key={i}
          className="min-w-[2px] rounded-t-[4px] bg-primary"
          style={{ flexGrow: s.minutes, height: HEIGHT[s.zone], opacity: OPACITY[s.zone] }}
        />
      ))}
    </div>
  )
}
