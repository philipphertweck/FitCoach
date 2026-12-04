import { createHash } from "node:crypto"
import type { Lang, WellnessMetric, WellnessPeriod } from "@fitcoach/shared"
import type { Anthropic } from "@posthog/ai"
import { and, eq } from "drizzle-orm"
import type { DB } from "../db/index.js"
import { type WellnessNote, wellnessNotes } from "../db/schema.js"
import { SYSTEM_PROMPT, withLanguage } from "../prompts/system.js"
import { buildWellnessNotePrompt } from "../prompts/wellness-note.js"
import { type History, INTRADAY, type Point, type Trend, weeklyAverages } from "./wellness-stats.js"

export type NoteInput = {
  metric: WellnessMetric
  period: WellnessPeriod
  unit: string
  series: Point[]
  normal: { low: number; high: number } | null
  trend: Trend | null
  today: number | null
}

/** Exactly what Claude sees: weekly averages for 90d/1y keep the prompt small. */
export function noteInput(h: History, date: string): NoteInput {
  const settled = INTRADAY.has(h.metric) ? h.points.filter((p) => p.date !== date) : h.points
  const weekly = h.period === "90d" || h.period === "1y"
  return {
    metric: h.metric,
    period: h.period,
    unit: h.unit,
    series: weekly ? weeklyAverages(settled) : settled,
    normal: h.normal,
    trend: h.trend,
    today: INTRADAY.has(h.metric) ? null : h.today,
  }
}

/** No `lang`: a language switch must not regenerate the note (same rule as the recap). */
export const computeNoteHash = (input: NoteInput): string =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex")

export async function getStoredNote(
  db: DB,
  userId: string,
  metric: WellnessMetric,
  period: WellnessPeriod
): Promise<WellnessNote | undefined> {
  const [row] = await db
    .select()
    .from(wellnessNotes)
    .where(
      and(
        eq(wellnessNotes.userId, userId),
        eq(wellnessNotes.metric, metric),
        eq(wellnessNotes.period, period)
      )
    )
    .limit(1)
  return row
}

export async function upsertNote(
  db: DB,
  row: {
    userId: string
    metric: WellnessMetric
    period: WellnessPeriod
    inputHash: string
    content: string
    tokensUsed: number
  }
): Promise<WellnessNote> {
  const [saved] = await db
    .insert(wellnessNotes)
    .values(row)
    .onConflictDoUpdate({
      target: [wellnessNotes.userId, wellnessNotes.metric, wellnessNotes.period],
      set: {
        inputHash: row.inputHash,
        content: row.content,
        tokensUsed: row.tokensUsed,
        generatedAt: new Date(),
      },
    })
    .returning()
  return saved
}

export async function generateWellnessNote(
  anthropic: Anthropic,
  input: NoteInput,
  lang: Lang,
  userId: string
): Promise<{ content: string; tokensUsed: number }> {
  const res = await anthropic.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 300,
    system: withLanguage(SYSTEM_PROMPT, lang),
    messages: [{ role: "user", content: buildWellnessNotePrompt(input) }],
    posthogDistinctId: userId,
  })
  // posthog's wrapper types the result as message | stream; this call never streams
  if (!("content" in res)) return { content: "", tokensUsed: 0 }
  const first = res.content[0]
  return {
    content: first?.type === "text" ? first.text.trim() : "",
    tokensUsed: res.usage.input_tokens + res.usage.output_tokens,
  }
}
