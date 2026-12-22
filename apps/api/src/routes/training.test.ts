import Fastify from "fastify"
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  auth: true,
  createPlan: vi.fn(),
  changeDay: vi.fn(),
  rateWorkout: vi.fn(),
  setTimeOff: vi.fn(),
  saveFeeling: vi.fn(),
  saveEvents: vi.fn(async (_db: unknown, _u: string, e: unknown[]) => e.length),
}))
vi.mock("../db/index.js", () => ({ db: {} }))
vi.mock("../middleware/auth.js", () => ({
  authMiddleware: async (
    req: { user: unknown },
    reply: { code: (n: number) => { send: (b: object) => unknown } }
  ) => {
    if (!h.auth) return reply.code(401).send({ error: "Unauthorized" })
    req.user = { sub: "u1", email: "a@b.c" }
  },
}))
vi.mock("../services/plan/plan.js", async (orig) => ({
  ...(await orig<object>()),
  loadOverview: async () => ({ readiness: { level: "good", signals: [] }, load: null, plan: null }),
  createPlan: h.createPlan,
  changeDay: h.changeDay,
  rateWorkout: h.rateWorkout,
  setTimeOff: h.setTimeOff,
}))
vi.mock("../services/wellness.js", async (orig) => ({
  ...(await orig<object>()),
  saveFeeling: h.saveFeeling,
}))
vi.mock("../services/events.js", async (orig) => ({
  ...(await orig<object>()),
  saveEvents: h.saveEvents,
}))

import trainingRoutes from "./training.js"

const today = new Date().toISOString().slice(0, 10)
const call = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => {
  const f = Fastify()
  f.setValidatorCompiler(validatorCompiler)
  f.setSerializerCompiler(serializerCompiler)
  await f.register(trainingRoutes)
  return f.inject({ method, url, payload })
}
const id = "00000000-0000-4000-8000-000000000000"
const plan = {
  sport: "run",
  goal: "base",
  level: "recreational",
  availability: [45, 0, 45, 0, 0, 60, 90],
  event: null,
  date: today,
}

describe("training routes", () => {
  beforeEach(() => {
    h.auth = true
    vi.clearAllMocks()
  })
  it("rejects every route without a session", async () => {
    h.auth = false
    for (const [m, u] of [
      ["GET", `/training/overview?date=${today}`],
      ["GET", `/training/analysis?date=${today}`],
      ["POST", "/training/plan"],
      ["DELETE", "/training/plan"],
      ["PUT", "/training/plan/day"],
      ["PUT", "/training/plan/time-off"],
      ["PUT", "/training/feeling"],
      ["PUT", `/training/workouts/${id}/rating`],
      ["GET", `/events?date=${today}`],
      ["POST", "/events"],
      ["POST", "/events/import"],
      ["POST", "/events/read-link"],
      ["DELETE", `/events/${id}`],
    ] as const) {
      const res = await call(m, u, m === "GET" || m === "DELETE" ? undefined : {})
      expect([400, 401], `${m} ${u}`).toContain(res.statusCode)
    }
    expect((await call("GET", `/training/overview?date=${today}`)).statusCode).toBe(401)
    expect(h.createPlan).not.toHaveBeenCalled()
  })
  it("creates a plan and returns the overview", async () => {
    const res = await call("POST", "/training/plan", plan)
    expect(res.statusCode).toBe(200)
    expect(res.json().readiness.level).toBe("good")
    expect(h.createPlan).toHaveBeenCalledOnce()
  })
  it("rejects invalid plans", async () => {
    for (const bad of [
      { availability: [45, 0, 0, 0, 0, 0, 0] },
      { goal: "event" },
      { sport: "chess" },
      { date: "2020-01-01" },
      {
        goal: "event",
        event: { name: "x", sport: "run", date: "9999-12-31", distanceKm: 10, elevationM: null },
      },
    ])
      expect((await call("POST", "/training/plan", { ...plan, ...bad })).statusCode).toBe(400)
    expect(h.createPlan).not.toHaveBeenCalled()
  })
  it("answers 404 for unknown plans and workouts", async () => {
    h.changeDay.mockResolvedValue(false)
    h.rateWorkout.mockResolvedValue(false)
    const day = { day: today, minutes: 0, easy: false, date: today }
    expect((await call("PUT", "/training/plan/day", day)).statusCode).toBe(404)
    const rate = await call("PUT", `/training/workouts/${id}/rating`, { rating: 2 })
    expect(rate.statusCode).toBe(404)
  })
  it("checks time off, feeling and chosen workouts", async () => {
    h.setTimeOff.mockResolvedValue(true)
    h.changeDay.mockResolvedValue(true)
    const off = { from: "2027-02-01", to: "2027-02-10", kind: "holiday" }
    const put = async (path: string, body: object) =>
      (await call("PUT", `/training/${path}`, { ...body, date: today })).statusCode
    expect(await put("plan/time-off", { timeOff: [off] })).toBe(200)
    expect(h.setTimeOff).toHaveBeenCalledWith({}, "u1", [off])
    for (const bad of [{ to: "2027-01-31" }, { to: "2027-06-01" }, { kind: "party" }])
      expect(await put("plan/time-off", { timeOff: [{ ...off, ...bad }] })).toBe(400)
    expect(await put("feeling", { feeling: 3 })).toBe(200)
    expect(h.saveFeeling).toHaveBeenCalledWith({}, "u1", today, 3)
    expect(await put("feeling", { feeling: 4 })).toBe(400)
    const pick = { sport: "run", type: "tempo" }
    expect(await put("plan/day", { day: today, minutes: 60, pick })).toBe(200)
    expect(await put("plan/day", { day: today, minutes: 0, pick })).toBe(400)
    expect(
      await put("plan/day", { day: today, minutes: 60, pick: { ...pick, type: "event" } })
    ).toBe(400)
    h.setTimeOff.mockResolvedValue(false)
    expect(await put("plan/time-off", { timeOff: [] })).toBe(404)
  })
  it("imports a file and only reads https links", async () => {
    const content = "name,date\nCity Run,2027-04-01"
    expect((await call("POST", "/events/import", { content })).json()).toEqual({ saved: 1 })
    const link = await call("POST", "/events/read-link", { url: "http://example.com" })
    expect(link.statusCode).toBe(400)
  })
})
