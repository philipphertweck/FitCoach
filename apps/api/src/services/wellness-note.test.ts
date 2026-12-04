import type { Anthropic } from "@posthog/ai"
import { describe, expect, it } from "vitest"
import { SYSTEM_PROMPT, withLanguage } from "../prompts/system.js"
import { buildWellnessNotePrompt } from "../prompts/wellness-note.js"
import { computeNoteHash, generateWellnessNote, noteInput } from "./wellness-note.js"
import type { History } from "./wellness-stats.js"

const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.parse("2026-01-05") + i * 86_400_000).toISOString().slice(0, 10),
    value: 45 + (i % 3),
  }))
const history = (period: History["period"], n: number): History => ({
  metric: "rhr",
  period,
  unit: "bpm",
  points: days(n),
  today: 51,
  normal: { low: 45, high: 49 },
  average: 46,
  trend: "rising",
})

describe("noteInput", () => {
  it("7d and 30d send daily points", () => {
    expect(noteInput(history("7d", 7)).series).toHaveLength(7)
    expect(noteInput(history("30d", 30)).series).toHaveLength(30)
  })
  it("90d and 1y send weekly averages", () => {
    expect(noteInput(history("90d", 91)).series).toHaveLength(13)
    expect(noteInput(history("1y", 364)).series).toHaveLength(52)
  })
  it("carries only the fields the prompt needs", () =>
    expect(Object.keys(noteInput(history("7d", 7))).sort()).toEqual([
      "metric",
      "normal",
      "period",
      "series",
      "today",
      "trend",
      "unit",
    ]))
})

describe("computeNoteHash", () => {
  it("is stable for equal input", () => {
    const a = noteInput(history("30d", 30))
    expect(computeNoteHash(a)).toBe(computeNoteHash(structuredClone(a)))
  })
  it("changes when a series value changes", () => {
    const a = noteInput(history("30d", 30))
    const b = structuredClone(a)
    b.series[3].value += 1
    expect(computeNoteHash(b)).not.toBe(computeNoteHash(a))
  })
})

describe("buildWellnessNotePrompt", () => {
  it("contains the metric data and nothing user-identifying", () => {
    const p = buildWellnessNotePrompt(noteInput(history("7d", 7)))
    expect(p).toContain("bpm")
    expect(p).toContain("45–49")
    expect(p).toContain("2026-01-05")
    expect(p).not.toContain("rawData")
    expect(p).not.toContain("userId")
  })
})

describe("generateWellnessNote", () => {
  it("uses haiku with the language system prompt and returns text + tokens", async () => {
    let args: Record<string, unknown> = {}
    const anthropic = {
      messages: {
        create: async (a: Record<string, unknown>) => {
          args = a
          return {
            content: [{ type: "text", text: "Ok." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          }
        },
      },
    } as unknown as Anthropic
    const res = await generateWellnessNote(anthropic, noteInput(history("7d", 7)), "de", "u1")
    expect(args.model).toBe("claude-haiku-4-5-20251001")
    expect(args.system).toBe(withLanguage(SYSTEM_PROMPT, "de"))
    expect(args.posthogDistinctId).toBe("u1")
    expect(res).toEqual({ content: "Ok.", tokensUsed: 15 })
  })
})
