import { createHash } from "node:crypto"
import type {
  CreatePlan,
  DayChange,
  Overview,
  PlanChange,
  PlanEvent,
  PlanWeek,
  PlanWorkout,
  Readiness,
  TimeOff,
} from "@fitcoach/shared"
import { and, asc, eq, gte } from "drizzle-orm"
import type { DB } from "../../db/index.js"
import {
  type PlannedWorkout,
  type TrainingPlan,
  plannedWorkouts,
  trainingPlans,
} from "../../db/schema.js"
import {
  type Athlete,
  type Session,
  THRESHOLD_DAYS,
  type Thresholds,
  estimateFtp,
  loadAthlete,
  riegel,
  shiftDate,
} from "../athlete.js"
import { assessReadiness, assessStrain } from "../readiness.js"
import { type LoadDay, loadSeries, sessionLoad } from "../training-load.js"
import { loadWellness } from "../wellness.js"
import {
  type DraftWorkout,
  type EngineEvent,
  type EngineInput,
  WINDOW_DAYS,
  buildPlan,
  daysOff,
  mondayOf,
  outline,
} from "./engine.js"
import { goalLevels, levelOf } from "./level.js"
import { HARD, easyRunPace, withTargets } from "./workouts.js"

/** Expected race duration; without data a cautious middle value. */
export function eventHours(event: PlanEvent, t: Thresholds): number {
  if (event.durationHours) return event.durationHours
  const km = event.distanceKm
  if (!km) return 3
  const climb = (event.elevationM ?? 0) / 1000
  if (event.sport === "run") {
    const hour = 3_600_000 / (t.runPace?.value ?? 330)
    return riegel(3600, hour, km * 1000) / 3600 + climb * 0.15
  }
  if (event.sport === "ride") return km / 28 + climb * 0.35
  return km / 19
}

/** The plan's events by date. Plans saved before there could be several only have `event`. */
const planEvents = (plan: Pick<TrainingPlan, "event" | "events">): PlanEvent[] =>
  plan.events.length === 0 && plan.event ? [plan.event] : plan.events

const engineEvents = (plan: TrainingPlan, t: Thresholds): EngineEvent[] =>
  planEvents(plan).map((e) => ({ ...e, hours: eventHours(e, t) }))

/** Hard = threshold-like average load, or at least 10 minutes in heart-rate zones 4–5. */
export function wasHard(s: Session, load: number): boolean {
  if (s.seconds >= 1200 && load / (s.seconds / 3600) >= 78) return true
  return s.hrZones !== null && s.hrZones[3] + s.hrZones[4] >= 600
}

const fits = (w: { sport: string }, s: Session) =>
  w.sport === "triathlon" ? ["run", "ride", "swim"].includes(s.sport) : s.sport === w.sport

const isDone = (w: { sport: string; date: string }, sessions: Session[]) =>
  sessions.some((s) => s.date === w.date && s.seconds >= 600 && fits(w, s))

/** Ratings of the last five rated workouts shift the load by at most ±10 %. */
export function feedbackFactor(ratings: number[]): number {
  if (ratings.length === 0) return 1
  const mean = ratings.reduce((a, b) => a + b, 0) / ratings.length
  return Math.round((1 - (mean - 2) * 0.1) * 100) / 100
}

/** Longest single run allowed: 10 % over the longest of the last 30 days (Frandsen 2025). */
export function runCapMinutes(sessions: Session[], date: string, t: Thresholds): number {
  const from = shiftDate(date, -30)
  const runs = sessions.filter((s) => s.sport === "run" && s.date >= from)
  if (runs.length === 0) return 30
  const km = Math.max(...runs.map((s) => s.meters)) / 1000
  if (t.runPace && km > 0) return (km * 1.1 * easyRunPace(t.runPace.value)) / 60
  return (Math.max(...runs.map((s) => s.seconds)) / 60) * 1.1
}

export function engineInput(opts: {
  plan: TrainingPlan
  athlete: Athlete
  series: LoadDay[]
  stored: PlannedWorkout[]
  readiness: Readiness
  strained: boolean
  today: string
}): EngineInput {
  const { plan, athlete, series, stored, readiness, strained, today } = opts
  const { sessions, thresholds } = athlete
  const female = athlete.profile?.sex === "female"
  const monday = mondayOf(today)
  const loadOf = (s: Session) => sessionLoad(s, thresholds, female)
  const before = series.filter((d) => d.date < monday && d.date >= shiftDate(monday, -21))
  // After a longer break the best earlier fitness no longer counts, only today's.
  const paused = plan.timeOff.some(
    (t) => t.to < today && t.to >= shiftDate(monday, -21) && daysOff(t) >= 7
  )
  const reference = before.length && !paused ? before : series.slice(-1)
  const recent = sessions.filter((s) => s.date >= shiftDate(today, -6))
  const hard = new Set(recent.filter((s) => wasHard(s, loadOf(s))).map((s) => s.date))
  for (const w of stored)
    if (HARD.has(w.type) && w.date >= shiftDate(today, -6) && isDone(w, sessions)) hard.add(w.date)
  const todays = stored.find((w) => w.date === today)
  const trainedToday = sessions.filter((s) => s.date === today)
  const rated = stored.filter((w) => w.rating != null).slice(-5)
  return {
    sport: plan.sport,
    goal: plan.goal,
    level: plan.level,
    availability: plan.availability,
    events: engineEvents(plan, thresholds),
    dayChanges: plan.dayChanges,
    timeOff: plan.timeOff,
    startDate: plan.startDate,
    today,
    fitness: Math.max(0, ...reference.map((d) => d.ctl)),
    readiness: readiness.level,
    strained,
    doneLoad: sessions.filter((s) => s.date >= monday).reduce((sum, s) => sum + loadOf(s), 0),
    doneToday:
      (todays !== undefined && isDone(todays, sessions)) ||
      trainedToday.reduce((sum, s) => sum + loadOf(s), 0) >= 25,
    trainedDates: sessions
      .filter((s) => s.date >= shiftDate(today, -6) && s.seconds >= 600 && s.sport !== "other")
      .map((s) => s.date),
    hardDates: [...hard].sort((a, b) => a.localeCompare(b)),
    runCap: runCapMinutes(sessions, today, thresholds),
    feedback: feedbackFactor(rated.map((w) => w.rating as number)),
  }
}

const hashOf = (today: string, drafts: DraftWorkout[]) =>
  createHash("sha256")
    .update(JSON.stringify([today, drafts]))
    .digest("hex")

type Brief = PlanChange["after"]
const brief = (w: DraftWorkout | PlannedWorkout | undefined): Brief =>
  w ? { sport: w.sport, type: w.type, minutes: w.minutes } : null

/** Days from `from` to before `until` whose workout differs. */
export function planChanges(
  before: (DraftWorkout | PlannedWorkout)[],
  after: DraftWorkout[],
  from: string,
  until: string
): PlanChange[] {
  const changes: PlanChange[] = []
  for (let date = from; date < until; date = shiftDate(date, 1)) {
    const change = {
      date,
      before: brief(before.find((w) => w.date === date)),
      after: brief(after.find((w) => w.date === date)),
    }
    if (JSON.stringify(change.before) !== JSON.stringify(change.after)) changes.push(change)
  }
  return changes
}

/** Replaces everything not yet trained with the new plan; past days stay as history. */
async function saveBuild(
  db: DB,
  userId: string,
  today: string,
  doneToday: boolean,
  drafts: DraftWorkout[]
): Promise<void> {
  const buildHash = hashOf(today, drafts)
  await db.transaction(async (tx) => {
    // Row lock: Home and Plan load in parallel and must not both rebuild.
    const [plan] = await tx
      .select({ builtFor: trainingPlans.builtFor, buildHash: trainingPlans.buildHash })
      .from(trainingPlans)
      .where(eq(trainingPlans.userId, userId))
      .for("update")
    if (!plan || plan.buildHash === buildHash || (plan.builtFor ?? "") > today) return
    const from = doneToday ? shiftDate(today, 1) : today
    const old = await tx
      .delete(plannedWorkouts)
      .where(and(eq(plannedWorkouts.userId, userId), gte(plannedWorkouts.date, from)))
      .returning()
    // A new plan has nothing to compare with.
    const changes = plan.builtFor
      ? planChanges(old, drafts, from, shiftDate(plan.builtFor, WINDOW_DAYS))
      : []
    if (drafts.length)
      await tx.insert(plannedWorkouts).values(drafts.map((d) => ({ ...d, userId })))
    await tx
      .update(trainingPlans)
      .set({ builtFor: today, buildHash, changes })
      .where(eq(trainingPlans.userId, userId))
  })
}

const storedWorkouts = (db: DB, userId: string) =>
  db
    .select()
    .from(plannedWorkouts)
    .where(eq(plannedWorkouts.userId, userId))
    .orderBy(asc(plannedWorkouts.date))

const DAY = 86_400_000
/** The browser sends its local date; anything beyond time-zone distance must not touch the plan. */
export const isNow = (date: string) =>
  Math.abs(Date.parse(`${date}T12:00:00Z`) - Date.now()) < 1.75 * DAY

const PLAN_DISCIPLINES = new Set(["run", "ride", "swim"])

/** Minutes trained in the week from `start`, without the events themselves. */
export function trainedMinutes(sessions: Session[], start: string, events: PlanEvent[]): number {
  const end = shiftDate(start, 7)
  const races = new Set(events.map((e) => e.date))
  const seconds = sessions
    .filter(
      (s) => s.date >= start && s.date < end && PLAN_DISCIPLINES.has(s.sport) && !races.has(s.date)
    )
    .reduce((sum, s) => sum + s.seconds, 0)
  return Math.round(seconds / 60)
}

/** What was done in the weeks before this one, for the plan timeline. */
function pastWeeks(
  input: EngineInput,
  sessions: Session[],
  series: LoadDay[]
): Omit<PlanWeek, "level">[] {
  const monday = mondayOf(input.today)
  return outline(input, monday)
    .filter((w) => w.start < monday)
    .map((w) => {
      const end = shiftDate(w.start, 7)
      const days = series.filter((d) => d.date >= w.start && d.date < end)
      const minutes = trainedMinutes(sessions, w.start, input.events)
      return {
        start: w.start,
        phase: w.phase,
        recovery: w.recovery,
        load: days.reduce((s, d) => s + d.load, 0),
        minutes,
        doneMinutes: minutes,
        fitness: days.at(-1)?.ctl ?? 0,
      }
    })
}

/**
 * Today's readiness, load and plan. Re-plans on the way: new activities, last night's recovery,
 * changed days and ratings all flow in, without any Claude call.
 */
export async function loadOverview(db: DB, userId: string, today: string): Promise<Overview> {
  const storedPlan = () =>
    db.select().from(trainingPlans).where(eq(trainingPlans.userId, userId)).limit(1)
  const [athlete, wellness, [plan]] = await Promise.all([
    loadAthlete(db, userId, today),
    loadWellness(db, userId, today, 61),
    storedPlan(),
  ])
  const series = loadSeries(athlete, today)
  const last = series.at(-1)
  const load = last ? { atl: last.atl, ctl: last.ctl, tsb: last.tsb } : null
  // Yesterday's form: a session done today must not lower the readiness it was based on.
  const readiness = assessReadiness(wellness, today, series.at(-2)?.tsb ?? null)
  const strain = assessStrain(wellness, today)
  const ftp: Overview["ftp"] = {
    value: athlete.thresholds.ftp?.value ?? null,
    source: athlete.thresholds.ftp?.source ?? null,
    estimate: estimateFtp(
      athlete.sessions.filter((s) => s.date >= shiftDate(today, -THRESHOLD_DAYS)),
      athlete.thresholds
    ),
    weightKg: athlete.profile?.weightKg ?? null,
  }
  if (!plan) return { readiness, strain, load, ftp, plan: null }

  const input = engineInput({
    plan,
    athlete,
    series,
    stored: await storedWorkouts(db, userId),
    readiness,
    strained: strain.length > 0,
    today,
  })
  const built = buildPlan(input)
  let changes = plan.changes
  if (isNow(today) && plan.buildHash !== hashOf(today, built.workouts)) {
    await saveBuild(db, userId, today, input.doneToday, built.workouts)
    changes = (await storedPlan())[0]?.changes ?? []
  }

  const workouts = (await storedWorkouts(db, userId)).map((w): PlanWorkout => {
    const missed = w.date < today ? "missed" : "planned"
    return {
      id: w.id,
      date: w.date,
      sport: w.sport,
      type: w.type,
      minutes: w.minutes,
      load: w.load,
      phase: w.phase,
      reason: w.reason,
      rating: w.rating,
      status: w.date <= today && isDone(w, athlete.sessions) ? "done" : missed,
      steps: withTargets(w.steps, w.sport, athlete.thresholds),
    }
  })
  const done = trainedMinutes(athlete.sessions, mondayOf(today), input.events)
  const weeks = built.weeks.map((w, i) => {
    const doneMinutes = i === 0 ? done : 0
    return { ...w, minutes: w.minutes + doneMinutes, doneMinutes }
  })
  const fitness = load?.ctl ?? 0
  const events = goalLevels(input.events, plan.level, weeks, today, fitness)
  return {
    readiness,
    strain,
    load,
    ftp,
    plan: {
      sport: plan.sport,
      goal: plan.goal,
      level: plan.level,
      availability: plan.availability,
      events,
      fitnessLevel: {
        current: levelOf(fitness),
        outlook: levelOf(Math.max(fitness, ...weeks.map((w) => w.fitness))),
      },
      dayChanges: plan.dayChanges,
      timeOff: plan.timeOff,
      changes,
      startDate: plan.startDate,
      workouts,
      weeks: [...pastWeeks(input, athlete.sessions, series), ...weeks].map((w) => ({
        ...w,
        level: levelOf(w.fitness),
      })),
    },
  }
}

/**
 * Creates or changes the plan. Past workouts and events stay; phases only restart when the sport, the
 * goal or the next event changes.
 */
export async function createPlan(db: DB, userId: string, body: CreatePlan): Promise<void> {
  const { date, ...plan } = body
  await db.transaction(async (tx) => {
    const [old] = await tx
      .select()
      .from(trainingPlans)
      .where(eq(trainingPlans.userId, userId))
      .for("update")
    const goalKept = old?.sport === plan.sport && old.goal === plan.goal
    const before = goalKept ? planEvents(old) : []
    const past = before.filter((e) => e.date <= date)
    const next = before.find((e) => e.date > date)
    // After a finished event the weeks count from there, so the start can stay.
    const same = goalKept && (past.length > 0 || next?.date === plan.events[0]?.date)
    const row = {
      ...plan,
      event: null,
      events: [...past, ...plan.events],
      startDate: same ? old.startDate : date,
      dayChanges: old?.dayChanges ?? {},
      builtFor: null,
      buildHash: null,
    }
    await tx
      .insert(trainingPlans)
      .values({ ...row, userId })
      .onConflictDoUpdate({ target: trainingPlans.userId, set: row })
  })
}

export async function deletePlan(db: DB, userId: string): Promise<void> {
  await db.delete(trainingPlans).where(eq(trainingPlans.userId, userId))
}

/** Sets or clears the time available on one day. Returns false without a plan. */
export function changeDay(db: DB, userId: string, change: DayChange): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .select({ dayChanges: trainingPlans.dayChanges })
      .from(trainingPlans)
      .where(eq(trainingPlans.userId, userId))
      .for("update")
    if (!plan) return false
    const { [change.day]: _old, ...rest } = plan.dayChanges
    const dayChanges =
      change.minutes === null
        ? rest
        : {
            ...rest,
            [change.day]: { minutes: change.minutes, easy: change.easy, pick: change.pick },
          }
    await tx.update(trainingPlans).set({ dayChanges }).where(eq(trainingPlans.userId, userId))
    return true
  })
}

/**
 * Replaces the list of holidays and sick days. Earlier changes to days in a new range are dropped,
 * so that the days really are free; a later change can still open one of them.
 */
export function setTimeOff(db: DB, userId: string, timeOff: TimeOff[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .select({ dayChanges: trainingPlans.dayChanges, timeOff: trainingPlans.timeOff })
      .from(trainingPlans)
      .where(eq(trainingPlans.userId, userId))
      .for("update")
    if (!plan) return false
    const covers = (list: TimeOff[], day: string) => list.some((t) => day >= t.from && day <= t.to)
    const dayChanges = Object.fromEntries(
      Object.entries(plan.dayChanges).filter(
        ([day]) => !covers(timeOff, day) || covers(plan.timeOff, day)
      )
    )
    await tx
      .update(trainingPlans)
      .set({ timeOff, dayChanges })
      .where(eq(trainingPlans.userId, userId))
    return true
  })
}

export async function rateWorkout(
  db: DB,
  userId: string,
  id: string,
  rating: number
): Promise<boolean> {
  const rows = await db
    .update(plannedWorkouts)
    .set({ rating })
    .where(and(eq(plannedWorkouts.id, id), eq(plannedWorkouts.userId, userId)))
    .returning({ id: plannedWorkouts.id })
  return rows.length > 0
}
