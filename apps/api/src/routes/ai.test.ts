import Fastify from "fastify"
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  upsertRecap: vi.fn(),
  create: vi.fn(),
  history: null as unknown,
  notes: new Map<string, Record<string, unknown>>(),
}))

vi.mock("../db/index.js", () => ({
  db: {
    select: () => ({
      from: () => ({
        // awaitable itself (resolves to []) and chainable with limit/orderBy
        where: () =>
          Object.assign(Promise.resolve([]), { limit: async () => [], orderBy: async () => [] }),
      }),
    }),
  },
}))
vi.mock("../env.js", () => ({ env: { FRONTEND_URL: "http://localhost:3001" } }))
vi.mock("../middleware/auth.js", () => ({
  authMiddleware: async (req: { user: unknown }) => {
    req.user = { sub: "u1", email: "a@b.c" }
  },
}))
vi.mock("../services/anthropic-client.js", () => ({
  hasAnthropicKey: async () => true,
  requireAnthropicClient: async () => ({ messages: { create: h.create } }),
}))
vi.mock("../prompts/recommendation.js", async (orig) => ({
  ...(await orig<object>()),
  buildRecommendationPrompt: async () => "prompt",
}))
vi.mock("../services/daily-recap.js", async (orig) => ({
  ...(await orig<object>()),
  loadRecapInputs: async () => ({
    activities: [],
    profile: null,
    wellness: [],
    overview: { readiness: { level: "unknown", signals: [] }, load: null, plan: null },
  }),
  upsertRecap: h.upsertRecap,
}))

vi.mock("../services/wellness-stats.js", async (orig) => ({
  ...(await orig<object>()),
  loadHistory: async () => h.history,
}))
vi.mock("../services/wellness-note.js", async (orig) => ({
  ...(await orig<object>()),
  getStoredNote: async (_db: unknown, _u: string, metric: string, period: string) =>
    h.notes.get(`${metric}/${period}`),
  upsertNote: async (_db: unknown, row: Record<string, unknown>) => {
    const saved = { ...row, generatedAt: new Date("2026-12-04T08:00:00Z") }
    h.notes.set(`${row.metric}/${row.period}`, saved)
    return saved
  },
}))

import { SYSTEM_PROMPT, withLanguage } from "../prompts/system.js"
import aiRoutes from "./ai.js"

async function app() {
  const f = Fastify()
  f.setValidatorCompiler(validatorCompiler)
  f.setSerializerCompiler(serializerCompiler)
  await f.register(aiRoutes)
  return f
}

const post = async (url: string, payload: object) =>
  (await app()).inject({ method: "POST", url, payload })

const oneDelta = () =>
  (async function* () {
    yield { type: "content_block_delta", delta: { type: "text_delta", text: "hi" } }
  })()

describe("ai routes language", () => {
  beforeEach(() => {
    h.upsertRecap.mockReset()
    h.create.mockReset()
  })

  it("rejects an unknown lang on recommendation and weekly-report", async () => {
    expect((await post("/ai/recommendation", { date: "2024-03-02", lang: "fr" })).statusCode).toBe(
      400
    )
    expect((await post("/ai/weekly-report", { lang: "fr" })).statusCode).toBe(400)
  })

  it("rejects an unknown lang on chat and activity-insight", async () => {
    expect((await post("/ai/chat", { message: "hi", lang: "fr" })).statusCode).toBe(400)
    expect(
      (
        await post("/ai/activity-insight", {
          activityId: "00000000-0000-4000-8000-000000000000",
          lang: "fr",
        })
      ).statusCode
    ).toBe(400)
  })

  it("activity-insight works without lang (defaults)", async () => {
    const res = await post("/ai/activity-insight", {
      activityId: "00000000-0000-4000-8000-000000000000",
    })
    expect(res.statusCode).toBe(404)
  })

  it("weekly-report with an empty body defaults lang to en", async () => {
    h.create.mockResolvedValueOnce({ content: [{ type: "text", text: "ok" }] })
    await post("/ai/weekly-report", {})
    expect(h.create).toHaveBeenCalledOnce()
    expect(h.create.mock.calls[0][0].system).toBe(withLanguage(SYSTEM_PROMPT, "en"))
  })

  it("weekly-report without a body defaults lang to en", async () => {
    h.create.mockResolvedValueOnce({ content: [{ type: "text", text: "ok" }] })
    await (await app()).inject({ method: "POST", url: "/ai/weekly-report" })
    expect(h.create).toHaveBeenCalledOnce()
    expect(h.create.mock.calls[0][0].system).toBe(withLanguage(SYSTEM_PROMPT, "en"))
  })

  it("recap input hash does not depend on lang", async () => {
    const hashes: string[] = []
    for (const lang of ["de", "en"]) {
      h.create.mockResolvedValueOnce(oneDelta())
      const res = await post("/ai/recommendation", { date: "2024-03-02", lang })
      expect(res.statusCode).toBe(200)
      hashes.push(h.upsertRecap.mock.calls.at(-1)?.[1].inputHash)
    }
    expect(h.upsertRecap).toHaveBeenCalledTimes(2)
    expect(hashes[0]).toBeTruthy()
    expect(hashes[0]).toBe(hashes[1])
  })
})

describe("wellness note", () => {
  const history = (points: { date: string; value: number }[]) => ({
    metric: "rhr",
    period: "30d",
    unit: "bpm",
    points,
    today: points.at(-1)?.value ?? null,
    normal: { low: 45, high: 49 },
    average: 47,
    trend: "rising",
    sd: 2,
  })
  const q = "metric=rhr&period=30d&date=2026-12-04"
  const body = { metric: "rhr", period: "30d", date: "2026-12-04" }
  beforeEach(() => {
    h.create.mockReset()
    h.notes.clear()
    h.history = history([{ date: "2026-12-04", value: 51 }])
    h.create.mockResolvedValue({
      content: [{ type: "text", text: "Ruhepuls steigt." }],
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  })
  const getNote = async () => (await app()).inject({ url: `/ai/wellness-note?${q}` })

  it("GET: no stored note → note null, hasKey true", async () => {
    expect((await getNote()).json()).toEqual({ hasKey: true, note: null })
  })

  it("GET: stored note with a different hash is stale", async () => {
    h.notes.set("rhr/30d", { content: "old", inputHash: "x", generatedAt: new Date() })
    expect((await getNote()).json().note).toMatchObject({ content: "old", stale: true })
  })

  it("POST: empty history → 422 and no Claude call", async () => {
    h.history = history([])
    const res = await post("/ai/wellness-note", body)
    expect(res.statusCode).toBe(422)
    expect(h.create).not.toHaveBeenCalled()
  })

  it("POST: generates, stores and returns a fresh note", async () => {
    const res = await post("/ai/wellness-note", { ...body, lang: "de" })
    expect(res.statusCode).toBe(200)
    expect(res.json().note).toEqual({
      content: "Ruhepuls steigt.",
      generatedAt: "2026-12-04T08:00:00.000Z",
      stale: false,
    })
    expect(h.create).toHaveBeenCalledTimes(1)
    expect(h.notes.get("rhr/30d")).toMatchObject({ tokensUsed: 15 })
  })

  it("POST: 400 on unknown metric", async () => {
    expect((await post("/ai/wellness-note", { ...body, metric: "skin" })).statusCode).toBe(400)
  })

  it("a note generated in German is not stale on a GET (hash ignores lang)", async () => {
    await post("/ai/wellness-note", { ...body, lang: "de" })
    expect((await getNote()).json().note.stale).toBe(false)
  })
})
