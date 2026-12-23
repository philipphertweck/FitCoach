import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatDay, formatHours, mondayOf } from "@/lib/training"
import { localDate } from "@/lib/utils"

const MAX = 300
/** Starting points in minutes per weekday; every day can be changed afterwards. */
const PRESETS = [
  [0, 45, 0, 45, 0, 90, 0],
  [0, 60, 0, 60, 0, 120, 60],
  [0, 75, 60, 75, 0, 180, 90],
  [60, 90, 60, 90, 0, 240, 180],
]
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)

/** A week at a glance: one slider per weekday, whose filled part is the time available. */
export function AvailabilityEditor({
  value,
  onChange,
}: Readonly<{ value: number[]; onChange: (v: number[]) => void }>) {
  const { t, locale } = useI18n()
  const s = t.plan.setup
  const monday = mondayOf(localDate())
  const set = (day: number, minutes: number) => {
    // Less than 20 minutes is no session: the first stop is half an hour.
    const skip = value[day] > 15 ? 0 : 30
    const next = minutes === 15 ? skip : minutes
    onChange(value.map((m, i) => (i === day ? next : m)))
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p data-testid="week-total" className="text-sm text-muted-foreground">
          <b className="text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {formatHours(sum(value), locale)}
          </b>{" "}
          {s.perWeek(value.filter((m) => m > 0).length)}
        </p>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">{s.presets}</legend>
          {PRESETS.map((p) => (
            <Button
              key={sum(p)}
              type="button"
              size="sm"
              variant="secondary"
              className="rounded-full"
              aria-pressed={p.every((m, i) => m === value[i])}
              onClick={() => onChange(p)}
            >
              {formatHours(sum(p), locale)}
            </Button>
          ))}
        </fieldset>
      </div>
      <ul className="space-y-1">
        {value.map((minutes, i) => {
          const day = addDays(monday, i)
          return (
            <li key={day} className="flex h-10 items-center gap-3">
              <span aria-hidden="true" className="w-7 shrink-0 text-sm font-semibold">
                {formatDay(day, locale, { weekday: "short" })}
              </span>
              <input
                type="range"
                min={0}
                max={MAX}
                step={15}
                value={minutes}
                aria-label={formatDay(day, locale, { weekday: "long" })}
                aria-valuetext={minutes ? t.plan.minutes(minutes) : s.none}
                onChange={(e) => set(i, Number(e.target.value))}
                className="slider min-w-0 flex-1"
                style={{ "--fill": `${(minutes / MAX) * 100}%` } as React.CSSProperties}
              />
              <span
                aria-hidden="true"
                className={`w-16 shrink-0 text-right text-sm tabular-nums ${minutes ? "font-semibold" : "text-muted-foreground"}`}
              >
                {minutes
                  ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")} h`
                  : s.none}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
