import type {
  DayChanges,
  Discipline,
  Phase,
  PlanEvent,
  PlanGoal,
  PlanLevel,
  PlanReason,
  PlanSport,
  PlanWeek,
  ReadinessLevel,
  Step,
  TimeOff,
  WorkoutSport,
  WorkoutType,
} from "@fitcoach/shared"
import { shiftDate } from "../athlete.js"
import { HARD, buildSteps, stepsLoad } from "./workouts.js"

/** An event with its expected duration. */
export type EngineEvent = PlanEvent & { hours: number }

export type EngineInput = {
  sport: PlanSport
  goal: PlanGoal
  level: PlanLevel
  availability: number[]
  /** By date. */
  events: EngineEvent[]
  dayChanges: DayChanges
  timeOff: TimeOff[]
  startDate: string
  today: string
  /** Best 42-day load of the three weeks before this Monday: a recovery week must not reset progress. */
  fitness: number
  readiness: ReadinessLevel
  /** Recovery has been off for days: nothing hard today and tomorrow. */
  strained: boolean
  /** Load already done this week. */
  doneLoad: number
  /** True once today's training is done: today is no longer planned. */
  doneToday: boolean
  /** Days with training this week and in the last 6 days. */
  trainedDates: string[]
  /** Days with hard training, last 7 days. */
  hardDates: string[]
  /** Longest single run allowed now, minutes. */
  runCap: number
  /** 0.9–1.1 from workout ratings. */
  feedback: number
}

export type DraftWorkout = {
  date: string
  sport: WorkoutSport
  type: WorkoutType
  minutes: number
  load: number
  phase: Phase
  reason: PlanReason | null
  steps: Step[]
}

/** Workouts are fixed for one week at a time; later weeks only have a load outlook. */
export const WINDOW_DAYS = 7
const OPEN_WEEKS = 8
// Two years plus margin (see CreatePlanSchema): a stored date must never cause an endless loop.
const MAX_WEEKS = 120
const MIN_CAP = 20
const MIN_HARD = 35

const dayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
export const mondayOf = (date: string) => shiftDate(date, -dayIndex(date))
const diffDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** 8–14 days depending on race duration (best supported range in Wang 2023). */
export const taperDays = (eventHours: number) => {
  if (eventHours < 1.5) return 8
  return eventHours < 3 ? 10 : 14
}

/** Volume share on a taper day: falls from 70 % to 35 %, i.e. 41–60 % less overall (Wang 2023). */
export const taperShare = (daysToEvent: number, days: number) =>
  0.35 + 0.35 * Math.min(1, daysToEvent / days)

type Outline = {
  start: string
  index: number
  phase: Phase
  recovery: boolean
  /** The event this week prepares for or recovers from. */
  event: EngineEvent | null
}

/** Mondays from `first` to `last`, at most MAX_WEEKS. */
function weekStarts(first: string, last: string): string[] {
  const count = Math.floor(diffDays(first, last) / 7) + 1
  return Array.from({ length: Math.min(MAX_WEEKS, Math.max(0, count)) }, (_, i) =>
    shiftDate(first, 7 * i)
  )
}

/** Weeks that recover from an event. The next one may be close: it needs at least its race week. */
function recoveryWeeks(event: EngineEvent, next: EngineEvent | undefined): number {
  const wanted = event.hours >= 4 ? 2 : 1
  if (!next) return wanted
  const between = diffDays(mondayOf(event.date), mondayOf(next.date)) / 7 - 1
  return between <= 1 ? Math.max(0, between) : Math.min(wanted, between - 1)
}

/** Base, build, peak, taper and recovery for one event, starting on Monday `first`. */
function eventBlock(first: string, event: EngineEvent, next: EngineEvent | undefined) {
  const raceWeek = mondayOf(event.date)
  const taperFrom = shiftDate(event.date, -taperDays(event.hours))
  // A week counts as taper when most of it lies in the taper.
  const load = Math.max(0, Math.ceil(diffDays(first, shiftDate(taperFrom, -3)) / 7))
  let peak = 0
  if (load >= 8) peak = 2
  else if (load >= 5) peak = 1
  const build = Math.min(8, Math.ceil((load - peak) * 0.5))
  const base = load - peak - build
  const last = shiftDate(raceWeek, 7 * recoveryWeeks(event, next))
  return weekStarts(first, last).map((start, i) => {
    let phase: Phase = "taper"
    if (start > raceWeek) phase = "recovery"
    else if (i < base) phase = "base"
    else if (i < base + build) phase = "build"
    else if (i < load) phase = "peak"
    // No recovery week right before the peak block or the taper: that would waste the build-up.
    const recovery = i % 4 === 3 && i < load - 1 && phase !== "peak"
    return { start, phase, recovery, event }
  })
}

/** Phases of the whole plan, one entry per Monday week. Depends only on the plan, never on today. */
export function outline(
  p: Pick<EngineInput, "goal" | "events" | "startDate">,
  until: string
): Outline[] {
  const first = mondayOf(p.startDate)
  if (p.events.length === 0)
    return weekStarts(first, until).map((start, i) => {
      const building = p.goal === "faster" && i >= 4
      const phase = building ? "build" : "base"
      return { start, index: i, phase, recovery: i % 4 === 3, event: null }
    })
  const weeks: Omit<Outline, "index">[] = []
  p.events.forEach((event, i) => {
    const last = weeks.at(-1)
    weeks.push(...eventBlock(last ? shiftDate(last.start, 7) : first, event, p.events[i + 1]))
  })
  return weeks.slice(0, MAX_WEEKS).map((w, index) => ({ ...w, index }))
}

// Weekly load relative to current fitness (rule of thumb): above 1 builds, 1 maintains.
const FACTOR: Record<Phase, number> = {
  base: 1.15,
  build: 1.25,
  peak: 1.2,
  taper: 1.2,
  race: 1.2,
  recovery: 0.5,
}
/**
 * Smallest step while building, in load per day: about 3 fitness points a week for cyclists, 1.5 for
 * mixed plans and less for runners (rule of thumb). A percentage alone would leave most of the time
 * unused at a low fitness.
 */
const STEP: Record<PlanSport, number> = { ride: 20, run_ride: 10, triathlon: 10, run: 5 }
const RECOVERY_WEEK = 0.65
const MIN_WEEK_LOAD = 90

function weekFactor(input: EngineInput, w: Outline): number {
  if (w.phase === "recovery") return FACTOR.recovery
  let f = FACTOR[w.phase]
  if (input.goal === "maintain") f = 1
  if (input.goal === "comeback") f = 1.1
  if (input.level === "competitive" && f > 1.1) f += 0.05
  return f
}

/** Load a normal week should have, before a recovery week or taper cuts it. */
function weekTarget(input: EngineInput, w: Outline, fitness: number): number {
  const building = w.phase !== "recovery" && !["maintain", "comeback"].includes(input.goal)
  const daily = Math.max(fitness * weekFactor(input, w), building ? fitness + STEP[input.sport] : 0)
  // Recovery after a race stays below fitness, however low that is.
  return Math.max(MIN_WEEK_LOAD, daily * 7) * input.feedback
}

const HARD_TYPES: Record<Phase, WorkoutType[]> = {
  base: ["tempo"],
  build: ["threshold", "vo2"],
  peak: ["race_pace", "vo2"],
  taper: ["race_pace", "vo2"],
  race: [],
  recovery: [],
}

function hardTypes(input: EngineInput, w: Outline): WorkoutType[] {
  if (w.recovery) return ["tempo"]
  if (input.goal === "maintain") return ["threshold", "vo2"]
  // Competitive athletes gained more with polarised training, recreational ones with pyramidal (Rosenblat 2025).
  if (w.phase === "base" && input.level === "competitive") return ["vo2", "tempo"]
  return HARD_TYPES[w.phase]
}

function hardQuota(input: EngineInput, w: Outline, days: number, raceWeek: boolean): number {
  if (w.phase === "recovery") return 0
  if (input.goal === "comeback" && w.index < 4) return 0
  if (w.recovery || raceWeek || days <= 2) return 1
  const strong = input.level === "competitive"
  // Three long rides are two easy ones and a hard one: mostly easy training stays the rule.
  if (input.goal === "comeback" || (days === 3 && (!strong || input.sport === "ride"))) return 1
  return w.phase === "base" && !strong && input.goal !== "maintain" ? 1 : 2
}

function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) return [[]]
  return items.flatMap((x, i) => combinations(items.slice(i + 1), size - 1).map((c) => [x, ...c]))
}

function best<T>(options: T[], score: (o: T) => number): T | undefined {
  let top: T | undefined
  let topScore = Number.NEGATIVE_INFINITY
  for (const o of options) {
    const s = score(o)
    if (s > topScore) {
      top = o
      topScore = s
    }
  }
  return top
}

type Day = { date: string; cap: number; forced: boolean }

export const daysOff = (t: TimeOff) => diffDays(t.from, t.to) + 1

const isOff = (input: EngineInput, date: string) =>
  input.timeOff.some((t) => date >= t.from && date <= t.to)

/** Easy days after an illness or a long break. Rule of thumb: as many as the illness lasted, 2 to 7. */
const isEasingIn = (input: EngineInput, date: string) =>
  input.timeOff.some((t) => {
    const pause = daysOff(t) >= 10 ? 3 : 0
    const easy = t.kind === "sick" ? Math.min(7, Math.max(2, daysOff(t))) : pause
    return date > t.to && date <= shiftDate(t.to, easy)
  })

/** From two days before an event on, nothing hard. */
const isBeforeRace = (input: EngineInput, date: string) =>
  input.events.some((e) => date <= e.date && diffDays(date, e.date) < 3)

const isStrained = (input: EngineInput, date: string) =>
  input.strained && date >= input.today && date <= shiftDate(input.today, 1)

const mustBeEasy = (input: EngineInput, date: string) =>
  input.dayChanges[date]?.easy === true || isEasingIn(input, date) || isStrained(input, date)

/** Which of the available days to train on: keeps the longest day, spreads the rest. */
function pickDays(days: Day[], count: number): Day[] {
  if (days.length <= count) return days
  const longest = Math.max(...days.map((d) => d.cap))
  const options = combinations(days, count).filter((c) =>
    days.every((d) => !d.forced || c.includes(d))
  )
  return (
    best(options, (c) => {
      const neighbours = c.filter((d, i) => i > 0 && diffDays(c[i - 1].date, d.date) === 1).length
      const minutes = c.reduce((s, d) => s + Math.min(d.cap, 90), 0)
      return (c.some((d) => d.cap === longest) ? 100 : 0) - 10 * neighbours + minutes / 90
    }) ?? days
  )
}

/** Hard days at least 48 h apart, preferably not next to the long session. */
function pickHard(
  days: Day[],
  quota: number,
  long: string | undefined,
  taken: string[]
): Set<string> {
  const free = days.filter((d) => taken.every((t) => Math.abs(diffDays(t, d.date)) >= 2))
  for (let q = Math.min(quota, free.length); q > 0; q--) {
    const options = combinations(free, q).filter((c) =>
      c.every((d, i) => i === 0 || diffDays(c[i - 1].date, d.date) >= 2)
    )
    const pick = best(options, (c) => {
      const gaps = c.map((d, i) => (i === 0 ? 3 : Math.min(3, diffDays(c[i - 1].date, d.date))))
      const atLong = long ? c.filter((d) => Math.abs(diffDays(d.date, long)) === 1).length : 0
      return Math.min(...gaps) - 2 * atLong
    })
    if (pick) return new Set(pick.map((d) => d.date))
  }
  return new Set()
}

const other = (s: Discipline): Discipline => (s === "run" ? "ride" : "run")

/** Sport per role. `n` counts sessions of the same role within the week. */
function sportFor(
  input: EngineInput,
  w: Outline,
  role: "long" | "hard" | "easy",
  n: number
): Discipline {
  if (input.sport === "run" || input.sport === "ride") return input.sport
  if (input.sport === "triathlon") {
    if (role === "long") return "ride"
    if (role === "hard") return n % 2 === 0 ? "run" : "ride"
    return (["swim", "run", "swim", "ride"] as const)[n % 4]
  }
  // Run + ride: the sport of the next event gets the key sessions, otherwise the sports take turns.
  const eventSport = w.event?.sport === "run" ? "run" : "ride"
  const main = w.event ? eventSport : (["ride", "run"] as const)[w.index % 2]
  if (role === "long") return main
  const first = w.event && role === "hard" ? main : other(main)
  return n % 2 === 0 ? first : other(first)
}

/** Days ahead for which the athlete chose a hard workout: the plan keeps its distance to them. */
const hardChoices = (input: EngineInput) =>
  Object.entries(input.dayChanges).flatMap(([date, { pick }]) =>
    date >= input.today && pick && HARD.has(pick.type) && !mustBeEasy(input, date) ? [date] : []
  )

const LONG_WEIGHT = { run: 1.6, ride: 2.2, swim: 1 }
const LONG_MAX = { run: 160, ride: 300, swim: 75 }
const EASY_MAX = { run: 75, ride: 120, swim: 60 }
/** Shorter easy rides are not worth getting changed for: the plan has fewer rides instead. */
const MIN_EASY_RIDE = 45
/** Load of an average session: 40 is about 50 easy minutes, 90 just under two hours. */
const SESSION_LOAD = 40
const RIDE_LOAD = 90
const to5 = (m: number) => Math.floor(m / 5) * 5

type Slot = Day & {
  role: "long" | "hard" | "easy"
  type: WorkoutType
  sport: WorkoutSport
  reason: PlanReason | null
}

/** Session length when an easy session of this week lasts `x` minutes. */
function slotMinutes(s: Slot, x: number, runCap: number): number {
  const d: Discipline = s.sport === "triathlon" ? "ride" : s.sport
  let wanted: number
  if (s.role === "hard" && d === "ride") wanted = Math.min(EASY_MAX.ride, Math.max(60, x))
  else if (s.role === "hard") wanted = Math.max(MIN_HARD, Math.min(75, 45 + x / 4))
  else if (s.role === "long") wanted = Math.min(LONG_MAX[d], x * LONG_WEIGHT[d])
  else wanted = Math.min(EASY_MAX[d], x)
  if (d === "run") wanted = Math.min(wanted, runCap)
  return Math.max(MIN_CAP, to5(Math.min(wanted, s.cap)))
}

type PlannedWeek = Omit<PlanWeek, "doneMinutes" | "level">

type WeekContext = {
  input: EngineInput
  outline: Outline
  /** Weeks after the current one. */
  ahead: number
  target: number
  fullTarget: number
  hardBefore: string[]
}

/** Days of the week with enough time, without the free days around the race. */
function trainingDays(input: EngineInput, start: string): Day[] {
  const all: Day[] = input.availability.map((cap, i) => {
    const date = shiftDate(start, i)
    const change = input.dayChanges[date]
    const usual = isOff(input, date) ? 0 : cap
    return { date, cap: change?.minutes ?? usual, forced: (change?.minutes ?? 0) >= MIN_CAP }
  })
  return all.filter(
    (d) =>
      d.cap >= MIN_CAP &&
      d.date >= input.startDate &&
      // Race day is the race; the day before it and after it stay free.
      input.events.every(
        (e) => d.date < shiftDate(e.date, -1) || d.date > shiftDate(e.date, e.hours >= 3 ? 3 : 1)
      )
  )
}

function maxSessions(input: EngineInput, w: Outline): number {
  if (w.phase === "recovery") return 3
  return input.goal === "comeback" ? 5 : 6
}

/** Sessions a week needs for its load. Cyclists get few long ones, unless their days are short. */
function sessionCount(input: EngineInput, w: Outline, days: Day[], load: number): number {
  let count = Math.ceil(load / SESSION_LOAD)
  if (input.sport === "ride" && days.length > 0) {
    const usual = days.reduce((sum, d) => sum + d.cap, 0) / days.length
    count = Math.round(load / Math.max(SESSION_LOAD, Math.min(RIDE_LOAD, usual * 0.75)))
  }
  return Math.min(maxSessions(input, w), Math.max(input.sport === "ride" ? 3 : 2, count))
}

/** The last of the days with the most time; none in short or recovery weeks. */
function pickLongDay(
  input: EngineInput,
  w: Outline,
  chosen: Day[],
  free: Day[]
): string | undefined {
  const longest = Math.max(0, ...free.map((d) => d.cap))
  if (chosen.length < 3 || longest < 60 || w.phase === "recovery") return undefined
  return free.findLast((d) => d.cap === longest && !mustBeEasy(input, d.date))?.date
}

type Choice = { role: Slot["role"]; sport: Discipline; type: WorkoutType }

/** The athlete's own choice for a day. A hard one turns easy where it would do harm. */
function pickedKind(input: EngineInput, d: Day, runCap: number): Choice | null {
  const pick = input.dayChanges[d.date]?.pick
  if (!pick) return null
  if (pick.type === "long") return { ...pick, role: "long" }
  if (!HARD.has(pick.type)) return { ...pick, role: "easy" }
  const harmful =
    d.cap < MIN_HARD ||
    (pick.sport === "run" && runCap < MIN_HARD) ||
    mustBeEasy(input, d.date) ||
    (d.date === input.today && input.readiness === "low") ||
    isBeforeRace(input, d.date)
  return harmful
    ? { sport: pick.sport, type: "endurance", role: "easy" }
    : { ...pick, role: "hard" }
}

/** Sport and type of one session before day changes and readiness are applied. */
function sessionKind(
  input: EngineInput,
  w: Outline,
  role: Slot["role"],
  n: number,
  cap: number,
  runCap: number
): { sport: WorkoutSport; type: WorkoutType } {
  const sport = sportFor(input, w, role, n)
  if (w.phase === "recovery") return { sport, type: "recovery" }
  if (role === "long") {
    const brickPhase = w.phase === "build" || w.phase === "peak"
    if (input.sport === "triathlon" && brickPhase && cap >= 75)
      return { sport: "triathlon", type: "brick" }
    return { sport, type: "long" }
  }
  // Without a run base an interval session would break the single-run limit.
  if (role === "easy" || (sport === "run" && runCap < MIN_HARD)) return { sport, type: "endurance" }
  const types = hardTypes(input, w)
  const type = types[(w.index + n) % types.length]
  return { sport, type: type === "race_pace" && !w.event ? "threshold" : type }
}

/**
 * Training days of the running week, chosen anew every day from what was really trained and which days
 * are left. Only as many as fit: a missed day must not fill every remaining one.
 */
function pickOpenDays(input: EngineInput, days: Day[], count: number, open: Day[]): Day[] {
  const trained = days
    .filter((d) => input.trainedDates.includes(d.date) && !open.includes(d))
    .map((d) => ({ ...d, forced: true }))
  const share = Math.ceil((count * open.length) / Math.max(1, days.length))
  // Six or more free days in a row up to Sunday: keep one of them for rest.
  const unbroken = open.length > 5 && dayIndex(open[0].date) === 7 - open.length
  const room = unbroken ? open.length - 1 : open.length
  const total = Math.min(count, trained.length + Math.min(share, room))
  const candidates = [...trained, ...open]
  return pickDays(candidates, Math.max(total, candidates.filter((d) => d.forced).length))
}

/** At least 10 m of climbing per km. */
const isHilly = (e: PlanEvent) =>
  (e.elevationM ?? 0) >= 10 * (e.distanceKm ?? Number.POSITIVE_INFINITY)

/** Easy-session length this week had on its first day: re-planning must not make sessions longer. */
const originalLength = (c: WeekContext) =>
  planWeek({
    ...c,
    input: {
      ...c.input,
      today: c.outline.start,
      readiness: "good",
      strained: false,
      doneLoad: 0,
      doneToday: false,
      trainedDates: [],
      hardDates: c.input.hardDates.filter((d) => d < c.outline.start),
    },
  }).easyMinutes

/** Zone an event is raced in; the longest ones are raced easier still. */
const raceZone = (event: EngineEvent | null) => (event && event.hours <= 1.5 ? 4 : 3)

function raceDay(input: EngineInput, event: EngineEvent): DraftWorkout {
  const minutes = Math.round(event.hours * 60)
  const steps = buildSteps({
    type: "event",
    sport: event.sport,
    minutes,
    level: input.level,
    raceZone: event.hours > 5 ? 2 : raceZone(event),
  })
  return {
    date: event.date,
    sport: event.sport,
    type: "event",
    minutes,
    load: stepsLoad(steps),
    phase: "race",
    reason: null,
    steps,
  }
}

/** Better one ride less than several short ones: drops easy rides until the others are long enough. */
function withoutShortRides(slots: Slot[], length: (list: Slot[]) => number): Slot[] {
  const kept = [...slots]
  while (length(kept) < MIN_EASY_RIDE) {
    const at = kept.findLastIndex((s) => s.type === "endurance" && !s.forced)
    if (at < 0) break
    kept.splice(at, 1)
  }
  return kept
}

function planWeek(c: WeekContext): {
  workouts: DraftWorkout[]
  hard: string[]
  easyMinutes: number
} {
  const { input, outline: w } = c
  const { today } = input
  const { event } = w
  const current = c.ahead === 0
  const races = input.events.filter((e) => mondayOf(e.date) === w.start)
  const eventInWeek = races.length > 0
  const days = trainingDays(input, w.start)
  // Frequency follows the full week, not the reduced one: tapering cuts minutes, not sessions.
  const count = sessionCount(input, w, days, input.sport === "ride" ? c.target : c.fullTarget)
  const open = (d: Pick<Day, "date">) =>
    !current || d.date > today || (d.date === today && !input.doneToday)
  const fixed = Math.max(count, days.filter((d) => d.forced).length)
  const anew = current && !eventInWeek
  const chosen = anew ? pickOpenDays(input, days, count, days.filter(open)) : pickDays(days, fixed)

  const runCap = input.runCap * 1.1 ** c.ahead
  const picks = new Map(
    chosen.filter(open).flatMap((d) => {
      const pick = pickedKind(input, d, runCap)
      return pick ? [[d.date, pick] as const] : []
    })
  )
  const pickedDays = (role: Slot["role"]) =>
    [...picks].filter(([, p]) => p.role === role).map(([date]) => date)
  const free = chosen.filter((d) => !picks.has(d.date))
  const longDay =
    eventInWeek || pickedDays("long").length ? undefined : pickLongDay(input, w, chosen, free)

  const hardDone = [
    ...(current ? input.hardDates.filter((d) => d >= w.start) : []),
    ...pickedDays("hard"),
  ]
  const quota = hardQuota(input, w, chosen.length, eventInWeek) - hardDone.length
  const hardDays = pickHard(
    free.filter(
      (d) =>
        open(d) &&
        d.cap >= MIN_HARD &&
        d.date !== longDay &&
        !mustBeEasy(input, d.date) &&
        !(d.date === today && input.readiness === "low") &&
        !isBeforeRace(input, d.date)
    ),
    Math.max(0, quota),
    longDay,
    [...c.hardBefore, ...hardChoices(input)]
  )

  const taper = event ? taperDays(event.hours) : 0
  const toEvent = (date: string) => (event ? diffDays(date, event.date) : Number.POSITIVE_INFINITY)
  const inTaper = (date: string) => toEvent(date) >= 0 && toEvent(date) <= taper
  const used = { long: 0, hard: hardDone.length, easy: 0 }

  const slots = chosen.map((d): Slot => {
    let role: Slot["role"] = "easy"
    const pick = picks.get(d.date)
    if (pick) role = pick.role
    else if (d.date === longDay) role = "long"
    else if (hardDays.has(d.date)) role = "hard"
    const n = used[role]++
    const kind = pick ?? sessionKind(input, w, role, n, d.cap, runCap)
    let type = kind.type
    let reason: PlanReason | null = null
    if (w.recovery) reason = "recovery_week"
    if (inTaper(d.date)) reason = "taper"
    const change = input.dayChanges[d.date]
    if (change) {
      reason = change.pick?.type === type ? "picked" : "day_changed"
      if (change.easy) type = "recovery"
    }
    if (isStrained(input, d.date) && reason !== "picked") reason = "strained"
    if (isEasingIn(input, d.date)) {
      type = "recovery"
      reason = "easing_in"
    }
    if (d.date === today && input.readiness === "low" && type !== "recovery") {
      type = "recovery"
      role = "easy"
      reason = "low_readiness"
    }
    return { ...d, role, sport: kind.sport, type, reason }
  })

  const hilly = event?.sport === "ride" && isHilly(event)
  const draft = (s: Slot, x: number, tapered = true): DraftWorkout => {
    const share = tapered && inTaper(s.date) ? taperShare(toEvent(s.date), taper) : 1
    const full = slotMinutes(s, x, runCap)
    // Cut the session itself, after all limits: otherwise a limited one would not get shorter.
    let minutes = Math.max(s.role === "hard" ? MIN_HARD : MIN_CAP, to5(full * share))
    if (s.type === "recovery") minutes = Math.min(minutes, 45)
    const steps = buildSteps({
      type: s.type,
      sport: s.sport,
      minutes,
      level: input.level,
      raceZone: raceZone(event),
      variant: w.index,
      hilly,
      fastFinish: w.phase === "peak",
    })
    const capped =
      s.sport === "run" &&
      s.type !== "recovery" &&
      full < slotMinutes(s, x, Number.POSITIVE_INFINITY)
    return {
      date: s.date,
      sport: s.sport,
      type: s.type,
      minutes,
      load: stepsLoad(steps),
      phase: w.phase,
      reason: s.reason ?? (capped ? "run_cap" : null),
      steps,
    }
  }
  /** Largest easy-session length whose week stays within `target`. */
  const solve = (list: Slot[], target: number, tapered = true) => {
    let x = MIN_CAP
    while (x < 180 && list.reduce((sum, s) => sum + draft(s, x + 5, tapered).load, 0) <= target)
      x += 5
    return x
  }

  // Size taper weeks as if there were no taper; the per-day share then does the cutting.
  // A race week or time off leaves fewer training days, which must not make each of them longer.
  const dates = Array.from({ length: 7 }, (_, i) => shiftDate(w.start, i))
  const short = eventInWeek || dates.some((d) => isOff(input, d) || isEasingIn(input, d))
  const normal = slots.filter((s) => s.reason !== "easing_in").length
  const size = short ? Math.min(1, normal / count) : 1
  let x = solve(slots, c.target * size, false)
  let remaining = slots.filter(open)
  // Did more than planned: shorten the rest. Missed something: never cram it into the remaining days.
  if (current && input.doneLoad > 0) {
    const left = Math.max(0, c.target - input.doneLoad)
    if (input.sport === "ride")
      remaining = withoutShortRides(remaining, (list) => solve(list, left))
    x = Math.min(x, solve(remaining, left))
  }
  if (current && today > w.start) x = Math.min(x, originalLength(c))
  const workouts = remaining.map((s) => draft(s, x))

  workouts.push(...races.filter(open).map((e) => raceDay(input, e)))
  return {
    workouts,
    hard: workouts.filter((x) => HARD.has(x.type)).map((x) => x.date),
    easyMinutes: x,
  }
}

const MAX_STREAK = 6

/** At most six training days in a row, also across Sunday: the last easy session makes way for rest. */
function withRestDays(input: EngineInput, workouts: DraftWorkout[]): DraftWorkout[] {
  const kept: DraftWorkout[] = []
  const busy = new Set(input.trainedDates)
  for (const w of workouts) {
    kept.push(w)
    busy.add(w.date)
    const run = Array.from({ length: MAX_STREAK + 1 }, (_, i) => shiftDate(w.date, -i))
    if (!run.every((d) => busy.has(d))) continue
    const at = kept.findLastIndex(
      (k) => run.includes(k.date) && k.type === "endurance" && !input.dayChanges[k.date]
    )
    if (at >= 0) busy.delete(kept.splice(at, 1)[0].date)
  }
  return kept
}

/**
 * Plans everything from today on. Pure and deterministic: the same training, recovery and
 * availability always give the same plan, and any change re-plans the rest.
 */
export function buildPlan(
  input: EngineInput,
  days = WINDOW_DAYS
): { workouts: DraftWorkout[]; weeks: PlannedWeek[] } {
  const thisMonday = mondayOf(input.today)
  const until = shiftDate(thisMonday, 7 * (OPEN_WEEKS - 1))
  const all = outline(input, until)
  let fitness = input.fitness
  let reference = fitness
  let hardBefore = input.hardDates
  const workouts: DraftWorkout[] = []
  const weeks: PlannedWeek[] = []
  for (const w of all.filter((o) => o.start >= thisMonday)) {
    const ahead = diffDays(thisMonday, w.start) / 7
    const fullTarget = weekTarget(input, w, reference)
    const target = w.recovery ? fullTarget * RECOVERY_WEEK : fullTarget
    const week = planWeek({ input, outline: w, ahead, target, fullTarget, hardBefore })
    workouts.push(...week.workouts)
    const planned = week.workouts.reduce((s, x) => s + x.load, 0)
    const load = planned + (ahead === 0 ? input.doneLoad : 0)
    // Expected fitness after the week (42-day average); a lighter week does not lower the reference.
    // A race counts as a normal day: one 24-hour event must not raise the plan behind it.
    const races = week.workouts.filter((x) => x.type === "event").reduce((s, x) => s + x.load, 0)
    const training = Math.max(load - races, Math.min(load, fitness * 7))
    fitness = training / 7 + (fitness - training / 7) * (41 / 42) ** 7
    reference = Math.max(reference * 0.98, fitness)
    weeks.push({
      start: w.start,
      phase: w.phase,
      recovery: w.recovery,
      load: Math.round(load),
      minutes: week.workouts.filter((x) => x.type !== "event").reduce((s, x) => s + x.minutes, 0),
      fitness: Math.round(fitness * 10) / 10,
    })
    hardBefore = [...hardBefore, ...week.hard].slice(-7)
  }
  const end = shiftDate(input.today, days)
  return { workouts: withRestDays(input, workouts).filter((x) => x.date < end), weeks }
}
