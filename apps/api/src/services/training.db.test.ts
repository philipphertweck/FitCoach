import type { CreatePlan } from "@fitcoach/shared"
import { eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "../db/schema.js"
import { loadAnalysis } from "./analysis.js"
import { saveFtp, shiftDate } from "./athlete.js"
import { deleteEvent, listEvents, saveEvents } from "./events.js"
import {
  changeDay,
  createPlan,
  deletePlan,
  loadOverview,
  rateWorkout,
  setTimeOff,
} from "./plan/plan.js"
import { saveFeeling } from "./wellness.js"

// Runs against a real Postgres, only when one is named explicitly (CI does).
const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)("training with a real database", () => {
  const client = postgres(url ?? "", { onnotice: () => {} })
  const db = drizzle(client, { schema })
  const today = new Date().toISOString().slice(0, 10)
  const plan: CreatePlan = {
    sport: "run",
    goal: "base",
    level: "recreational",
    availability: [60, 60, 60, 60, 60, 90, 90],
    events: [],
    date: today,
  }
  let userId = ""
  const overview = () => loadOverview(db, userId, today)
  const activity = (daysAgo: number, o: object = {}) => ({
    userId,
    externalId: `x${daysAgo}-${Math.random()}`,
    source: "garmin",
    sportType: "run",
    startDate: new Date(`${shiftDate(today, -daysAgo)}T00:30:00Z`),
    durationSeconds: 3000,
    distanceMeters: 9000,
    averageHeartRate: 140,
    maxHeartRate: 180,
    ...o,
  })

  beforeAll(async () => {
    await db.execute(sql`create extension if not exists vector`)
    await migrate(db, { migrationsFolder: "drizzle" })
    const [user] = await db
      .insert(schema.users)
      .values({ email: `t${Date.now()}@example.com`, passwordHash: "x" })
      .returning({ id: schema.users.id })
    userId = user.id
    await db.insert(schema.activities).values([
      ...Array.from({ length: 20 }, (_, i) => activity(2 + i * 2)),
      activity(3, {
        sportType: "ride",
        rawData: {
          normPower: 210.5,
          maxAvgPower_1200: 240,
          hrTimeInZone_1: 600,
          hrTimeInZone_2: 6000.5,
          hrTimeInZone_4: 700,
        },
      }),
    ])
  })
  afterAll(async () => {
    if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId))
    await client.end()
  })

  it("reads power and zones from the stored payload", async () => {
    const a = await loadAnalysis(db, userId, today)
    expect(a.thresholds.ftp).toEqual({ value: 228, source: "estimated" })
    expect(a.power.recent.find((p) => p.seconds === 1200)?.watts).toBe(240)
    expect(a.distribution).toMatchObject({ low: 90, moderate: 0, high: 10 })
    expect(a.weeks).toHaveLength(12)
    expect(a.series.length).toBeGreaterThan(30)
  })

  it("has load but no plan at first", async () => {
    const o = await overview()
    expect(o.plan).toBeNull()
    expect(o.load?.ctl).toBeGreaterThan(5)
  })

  it("creates a plan once, even when pages load in parallel", async () => {
    await createPlan(db, userId, plan)
    const all = await Promise.all([overview(), overview(), overview()])
    const dates = all[0].plan?.workouts.map((w) => w.date) ?? []
    expect(dates.length).toBeGreaterThan(1)
    expect(dates.every((d) => d < shiftDate(today, 7))).toBe(true)
    expect(new Set(dates).size).toBe(dates.length)
    for (const o of all) expect(o.plan?.workouts.map((w) => w.date)).toEqual(dates)
    const again = await overview()
    expect(again.plan?.workouts.map((w) => w.id)).toEqual(all[0].plan?.workouts.map((w) => w.id))
  })

  it("re-plans changed days and restores them", async () => {
    const day = (await overview()).plan?.workouts.find((w) => w.date > today)?.date ?? ""
    expect(await changeDay(db, userId, { day, minutes: 0, easy: false, date: today })).toBe(true)
    expect((await overview()).plan?.workouts.some((w) => w.date === day)).toBe(false)
    await changeDay(db, userId, { day, minutes: null, easy: false, date: today })
    expect((await overview()).plan?.workouts.some((w) => w.date === day)).toBe(true)
  })

  it("shows what a change did, plans around time off and reacts to the feeling", async () => {
    const day = (await overview()).plan?.workouts.find((w) => w.date > today)?.date ?? ""
    await changeDay(db, userId, { day, minutes: 0, easy: false, date: today })
    const changed = (await overview()).plan?.changes ?? []
    expect(changed.find((c) => c.date === day)).toMatchObject({ after: null })
    // Reading again must not wipe the list.
    expect((await overview()).plan?.changes).toEqual(changed)

    const off = { from: today, to: shiftDate(today, 6), kind: "holiday" as const }
    expect(await setTimeOff(db, userId, [off])).toBe(true)
    const away = (await overview()).plan
    expect(away?.workouts).toEqual([])
    expect(away?.dayChanges).toEqual({})
    expect(await setTimeOff(db, "00000000-0000-4000-8000-000000000000", [off])).toBe(false)
    await setTimeOff(db, userId, [])
    expect((await overview()).plan?.workouts.length).toBeGreaterThan(1)

    await saveFeeling(db, userId, today, 3)
    const tired = await overview()
    expect(tired.readiness.level).toBe("low")
    const now = tired.plan?.workouts.find((w) => w.date === today)
    if (now) expect(now.type).toBe("recovery")
    await saveFeeling(db, userId, today, null)
    expect((await overview()).readiness.level).toBe("unknown")
  })

  it("keeps past workouts and marks them done or missed", async () => {
    const row = {
      userId,
      sport: "run" as const,
      type: "endurance" as const,
      minutes: 45,
      load: 35,
      phase: "base" as const,
      steps: [{ kind: "steady" as const, minutes: 45, zone: 2 }],
    }
    await db.insert(schema.plannedWorkouts).values([
      { ...row, date: shiftDate(today, -2) },
      { ...row, date: shiftDate(today, -1) },
    ])
    await db.insert(schema.activities).values(activity(0))
    const past = (await overview()).plan?.workouts.filter((w) => w.date < today) ?? []
    expect(past.map((w) => w.status)).toEqual(["done", "missed"])
    expect(await rateWorkout(db, userId, past[0].id, 3)).toBe(true)
    const after = await overview()
    expect(after.plan?.workouts.find((w) => w.id === past[0].id)?.rating).toBe(3)
  })

  it("changing the plan keeps history and phases unless the goal changes", async () => {
    await db
      .update(schema.trainingPlans)
      .set({ startDate: shiftDate(today, -14) })
      .where(eq(schema.trainingPlans.userId, userId))
    await createPlan(db, userId, { ...plan, availability: [0, 45, 0, 45, 0, 60, 60] })
    const same = await overview()
    expect(same.plan?.startDate).toBe(shiftDate(today, -14))
    expect(same.plan?.workouts.filter((w) => w.date < today)).toHaveLength(2)
    await createPlan(db, userId, { ...plan, goal: "faster" })
    expect((await overview()).plan?.startDate).toBe(today)
    await createPlan(db, userId, plan)
  })

  it("trains for one event after the other and keeps the ones that are over", async () => {
    const race = (days: number, name: string) => ({
      name,
      sport: "run" as const,
      date: shiftDate(today, days),
      distanceKm: 21.1,
      elevationM: null,
    })
    const goal = { ...plan, goal: "event" as const }
    await createPlan(db, userId, { ...goal, events: [race(30, "A"), race(90, "B")] })
    const first = (await overview()).plan
    expect(first?.events.map((e) => e.name)).toEqual(["A", "B"])
    expect(first?.events[0].targetLevel).toBeGreaterThan(1)
    for (const w of first?.weeks ?? []) expect(w.level).toBeCloseTo(w.fitness / 3.1, 0)
    expect(first?.weeks.at(-1)?.phase).toBe("recovery")

    // A is over: changing the plan keeps it and its start.
    const startDate = shiftDate(today, -40)
    await db
      .update(schema.trainingPlans)
      .set({ startDate, events: [race(-3, "A"), race(90, "B")] })
      .where(eq(schema.trainingPlans.userId, userId))
    await createPlan(db, userId, { ...goal, events: [race(60, "C"), race(90, "B")] })
    const next = (await overview()).plan
    expect(next?.events.map((e) => [e.name, e.expectedLevel === null])).toEqual([
      ["A", true],
      ["C", false],
      ["B", false],
    ])
    expect(next?.startDate).toBe(startDate)
    expect(next?.weeks[0].minutes).toBeGreaterThan(0)
    expect(next?.weeks[0].doneMinutes).toBe(next?.weeks[0].minutes)
  })

  it("still reads plans saved with a single event", async () => {
    const event = {
      name: "Old",
      sport: "run" as const,
      date: shiftDate(today, 50),
      distanceKm: 10,
      elevationM: null,
    }
    await db
      .update(schema.trainingPlans)
      .set({ event, events: [] })
      .where(eq(schema.trainingPlans.userId, userId))
    expect((await overview()).plan?.events.map((e) => e.name)).toEqual(["Old"])
    await createPlan(db, userId, plan)
    expect((await overview()).plan?.events).toEqual([])
  })

  it("uses the athlete's own FTP next to the estimate", async () => {
    expect((await overview()).ftp).toMatchObject({ value: 228, source: "estimated" })
    await saveFtp(db, userId, 260)
    const estimate = { watts: 228, date: shiftDate(today, -3) }
    expect((await overview()).ftp).toMatchObject({ value: 260, source: "profile", estimate })
    await saveFtp(db, userId, null)
    expect((await overview()).ftp.source).toBe("estimated")
  })

  it("never rebuilds for another date and hides other users' data", async () => {
    const before = await overview()
    await loadOverview(db, userId, shiftDate(today, 30))
    expect((await overview()).plan?.workouts).toEqual(before.plan?.workouts)
    const stranger = "00000000-0000-4000-8000-000000000000"
    expect((await loadOverview(db, stranger, today)).plan).toBeNull()
    const id = before.plan?.workouts[0].id ?? ""
    expect(await rateWorkout(db, stranger, id, 1)).toBe(false)
  })

  it("saves, updates and deletes own events", async () => {
    const event = {
      name: "Club Run",
      sport: "run" as const,
      date: shiftDate(today, 60),
      location: null,
      distanceKm: 10,
      elevationM: null,
      url: null,
    }
    await saveEvents(db, userId, [event])
    await saveEvents(db, userId, [{ ...event, distanceKm: 12 }])
    const own = (await listEvents(db, userId, today)).filter((e) => e.own)
    expect(own).toEqual([expect.objectContaining({ name: "Club Run", distanceKm: 12 })])
    await deleteEvent(db, userId, own[0].id)
    expect((await listEvents(db, userId, today)).some((e) => e.own)).toBe(false)
  })

  it("deletes the plan with its workouts", async () => {
    await deletePlan(db, userId)
    expect((await overview()).plan).toBeNull()
    expect(await db.select().from(schema.plannedWorkouts)).toHaveLength(0)
  })
})
