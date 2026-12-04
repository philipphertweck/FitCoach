import Fastify from "fastify"
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: [] as unknown[], auth: { calls: 0 } }))

vi.mock("../db/index.js", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: async () => h.rows }) }) }) },
}))
vi.mock("../middleware/auth.js", () => ({
  authMiddleware: async (req: { user: unknown }) => {
    h.auth.calls++
    req.user = { sub: "u1", email: "a@b.c" }
  },
}))

import wellnessRoutes from "./wellness.js"

async function app() {
  const f = Fastify()
  f.setValidatorCompiler(validatorCompiler)
  f.setSerializerCompiler(serializerCompiler)
  await f.register(wellnessRoutes)
  return f
}

describe("GET /wellness", () => {
  beforeEach(() => {
    h.rows = []
  })

  it("returns today and days without id/userId/updatedAt", async () => {
    h.rows = [
      { id: "1", userId: "u1", date: "2024-03-01", sleepScore: 70, updatedAt: new Date() },
      { id: "2", userId: "u1", date: "2024-03-02", sleepScore: 80, updatedAt: new Date() },
    ]
    const res = await (await app()).inject({ url: "/wellness?date=2024-03-02" })
    const body = res.json()
    expect(res.statusCode).toBe(200)
    expect(body.days).toHaveLength(2)
    expect(body.today.sleepScore).toBe(80)
    expect(body.today).not.toHaveProperty("id")
    expect(body.today).not.toHaveProperty("userId")
    expect(body.today).not.toHaveProperty("updatedAt")
  })

  it("today is null when there is no row for the date", async () => {
    const body = (await (await app()).inject({ url: "/wellness?date=2024-03-02" })).json()
    expect(body).toMatchObject({ today: null, days: [] })
    expect(Object.values(body.normals).every((n) => n === null)).toBe(true)
  })

  it("rejects an invalid date", async () => {
    expect((await (await app()).inject({ url: "/wellness?date=nope" })).statusCode).toBe(400)
  })
})

const day = (offset: number) =>
  new Date(Date.parse("2026-12-04") + offset * 86_400_000).toISOString().slice(0, 10)
// 60 days ending 2026-12-04, resting HR alternating 40/50 → normal 40–50
const sixtyDays = () =>
  Array.from({ length: 60 }, (_, i) => ({
    id: String(i),
    userId: "u1",
    date: day(i - 59),
    restingHeartRate: i % 2 ? 50 : 40,
    sleepScore: null,
    sleepSeconds: 27000,
    updatedAt: new Date(),
  }))

describe("GET /wellness/history", () => {
  beforeEach(() => {
    h.rows = []
    h.auth.calls = 0
  })
  const get = async (q: string) => (await app()).inject({ url: `/wellness/history?${q}` })

  it("400 on unknown metric, period or a bad date", async () => {
    expect((await get("metric=skin&period=7d&date=2026-12-04")).statusCode).toBe(400)
    expect((await get("metric=rhr&period=2y&date=2026-12-04")).statusCode).toBe(400)
    expect((await get("metric=rhr&period=7d&date=nope")).statusCode).toBe(400)
  })

  it("empty series: no points and null stats", async () => {
    const res = await get("metric=spo2&period=30d&date=2026-12-04")
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      metric: "spo2",
      period: "30d",
      unit: "%",
      points: [],
      today: null,
      normal: null,
      average: null,
      trend: null,
    })
  })

  it("points only inside the period, normal from the last 60 days", async () => {
    h.rows = sixtyDays()
    const body = (await get("metric=rhr&period=7d&date=2026-12-04")).json()
    expect(body.points).toHaveLength(7)
    expect(body.points[0].date).toBe("2026-11-28")
    expect(body.today).toBe(50)
    expect(body.normal).toEqual({ low: 40, high: 50 })
    expect(body.unit).toBe("bpm")
    expect(body).not.toHaveProperty("sd")
  })

  it("sleep without any score falls back to hours", async () => {
    h.rows = sixtyDays()
    const body = (await get("metric=sleep&period=7d&date=2026-12-04")).json()
    expect(body.unit).toBe("h")
    expect(body.today).toBe(7.5)
  })

  it("calories: today's partial value is shown but left out of average and trend", async () => {
    h.rows = sixtyDays().map((r) => ({ ...r, caloriesTotal: r.date === "2026-12-04" ? 500 : 2000 }))
    const body = (await get("metric=calories&period=7d&date=2026-12-04")).json()
    expect(body.today).toBe(500)
    expect(body.points).toHaveLength(7)
    expect(body.average).toBe(2000)
    expect(body.trend).toBe("stable")
  })

  it("runs the auth preHandler", async () => {
    await get("metric=rhr&period=7d&date=2026-12-04")
    expect(h.auth.calls).toBe(1)
  })
})

describe("GET /wellness normals", () => {
  it("includes a normal range for every metric", async () => {
    h.rows = sixtyDays()
    const body = (await (await app()).inject({ url: "/wellness?date=2026-12-04" })).json()
    expect(body.normals.rhr).toEqual({ low: 40, high: 50 })
    expect(body.normals.spo2).toBeNull()
    expect(Object.keys(body.normals).sort()).toEqual([
      "battery",
      "calories",
      "hrv",
      "respiration",
      "rhr",
      "sleep",
      "spo2",
      "stress",
    ])
  })
})
