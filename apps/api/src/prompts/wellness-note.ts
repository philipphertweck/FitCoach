import type { NoteInput } from "../services/wellness-note.js"

const NAME: Record<NoteInput["metric"], string> = {
  sleep: "Sleep",
  hrv: "HRV (last night average)",
  battery: "Body Battery at wake",
  stress: "Average stress",
  rhr: "Resting heart rate",
  respiration: "Respiration rate during sleep",
  spo2: "SpO2 during sleep",
  calories: "Total calories",
}
const PERIOD: Record<NoteInput["period"], string> = {
  "7d": "last 7 days, daily values",
  "30d": "last 30 days, daily values",
  "90d": "last 90 days, weekly averages",
  "1y": "last year, weekly averages",
}
const r = (n: number) => String(Math.round(n * 10) / 10)

export function buildWellnessNotePrompt(input: NoteInput): string {
  const unit = input.unit ? ` ${input.unit}` : ""
  return [
    `Metric: ${NAME[input.metric]}${unit ? ` (unit:${unit})` : ""}`,
    `Period: ${PERIOD[input.period]}`,
    `Today: ${input.today == null ? "not final yet or missing (series ends before today)" : r(input.today) + unit}`,
    `Personal normal range (last 60 days): ${input.normal ? `${r(input.normal.low)}–${r(input.normal.high)}${unit}` : "not enough data yet"}`,
    `Trend over the period: ${input.trend ?? "unknown"}`,
    "Series:",
    ...input.series.map((p) => `${p.date}: ${r(p.value)}`),
    "",
    "In 2–3 sentences: where today sits relative to the normal range, where this period is heading, and one practical hint. Plain text, no headings, no lists.",
  ].join("\n")
}
