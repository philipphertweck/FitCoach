import type { Analysis, Overview, PlanWorkout, RaceEvent } from "@fitcoach/shared"

/** Browser-local date n days from now, as the app computes it. */
export const day = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString("sv-SE")
}
const weekday = (new Date().getDay() + 6) % 7
const monday = -weekday

const READY: Overview["readiness"] = {
  level: "good",
  signals: [
    { key: "hrv", ok: true, value: 58 },
    { key: "form", ok: true, value: -4.5 },
  ],
}

export const NO_PLAN: Overview = {
  readiness: { level: "unknown", signals: [] },
  strain: [],
  load: null,
  ftp: { value: null, source: null, estimate: null, weightKg: null },
  plan: null,
}

const TODAY: PlanWorkout = {
  id: "bbbbbbbb-0000-4000-8000-000000000001",
  date: day(0),
  sport: "run",
  type: "threshold",
  minutes: 60,
  load: 65,
  phase: "build",
  reason: null,
  status: "planned",
  rating: null,
  steps: [
    { kind: "warmup", minutes: 15, zone: 2 },
    { kind: "work", minutes: 8, zone: 4, repeat: 3, pace: { low: 280, high: 290 } },
    { kind: "rest", minutes: 3, zone: 1, repeat: 3 },
    { kind: "cooldown", minutes: 12, zone: 1 },
  ],
}

/** Event plan with one threshold run today; `change` replaces fields of that workout. */
export const overview = (change: Partial<PlanWorkout> = {}): Overview => ({
  readiness: READY,
  strain: [],
  load: { atl: 52, ctl: 48, tsb: -4 },
  ftp: {
    value: 260,
    source: "profile",
    estimate: { watts: 241, date: day(-12), rides: 8 },
    weightKg: 70,
  },
  plan: {
    sport: "run",
    goal: "event",
    level: "recreational",
    availability: [60, 60, 60, 60, 60, 60, 60],
    events: [
      {
        name: "Test Marathon",
        sport: "run",
        date: day(70),
        distanceKm: 42.2,
        elevationM: null,
        hours: 3.8,
        targetLevel: 20.3,
        expectedLevel: 14.8,
        targetHours: 6,
      },
    ],
    fitnessLevel: { current: 6.1, outlook: 14.8 },
    dayChanges: {},
    timeOff: [],
    changes: [],
    startDate: day(monday),
    workouts: [{ ...TODAY, ...change }],
    weeks: [
      {
        start: day(monday),
        phase: "build",
        recovery: false,
        load: 300,
        minutes: 300,
        doneMinutes: 90,
        fitness: 49,
        level: 15.8,
      },
      {
        start: day(monday + 7),
        phase: "taper",
        recovery: false,
        load: 180,
        minutes: 180,
        doneMinutes: 0,
        fitness: 48,
        level: 15.5,
      },
    ],
  },
})

export const EVENTS: { events: RaceEvent[] } = {
  events: [
    { name: "Berlin Marathon", sport: "run", country: "DE", location: "Berlin", confirmed: true },
    { name: "Alpen Radtour", sport: "ride", country: "AT", location: "Sölden", confirmed: false },
  ].map((e, i) => ({
    ...e,
    id: `e${i}`,
    sport: e.sport as RaceEvent["sport"],
    date: day(80 + i),
    distanceKm: 42.2,
    elevationM: null,
    url: null,
    own: false,
    ...(e.sport === "ride" && {
      distanceKm: null,
      options: [
        { distanceKm: 240, elevationM: 2960 },
        { distanceKm: 65, elevationM: 780 },
        { distanceKm: null, elevationM: null, durationHours: 24 },
      ],
    }),
  })),
}

export const EMPTY_ANALYSIS: Analysis = {
  thresholds: {
    maxHeartRate: null,
    restingHeartRate: 60,
    thresholdHeartRate: null,
    ftp: null,
    runPace: null,
    swimPace: null,
  },
  weightKg: null,
  series: [],
  ramp: null,
  weeks: [],
  distribution: null,
  power: { recent: [], year: [] },
  predictions: [],
  efficiency: { run: [], ride: [] },
}

export const ANALYSIS: Analysis = {
  thresholds: {
    maxHeartRate: { value: 188, source: "profile" },
    restingHeartRate: 48,
    thresholdHeartRate: { value: 168, source: "estimated" },
    ftp: { value: 250, source: "estimated" },
    runPace: { value: 285, source: "estimated" },
    swimPace: null,
  },
  weightKg: 70,
  series: Array.from({ length: 30 }, (_, i) => ({
    date: day(i - 29),
    load: 50,
    atl: 50 + (i % 5),
    ctl: 40 + i / 5,
    tsb: -8,
  })),
  ramp: 1.4,
  weeks: Array.from({ length: 12 }, (_, i) => ({
    start: day(monday - 7 * (11 - i)),
    load: 300,
    run: 3,
    ride: 2,
    swim: 0,
    other: 0,
  })),
  distribution: { low: 60, moderate: 25, high: 15, hours: 20 },
  power: {
    recent: [
      { seconds: 60, watts: 420 },
      { seconds: 1200, watts: 263 },
    ],
    year: [
      { seconds: 60, watts: 440 },
      { seconds: 1200, watts: 270 },
    ],
  },
  predictions: [
    { meters: 5000, seconds: 1350 },
    { meters: 21097.5, seconds: 6165 },
  ],
  efficiency: {
    run: [
      { month: "2026-10", value: 1.31, sessions: 6 },
      { month: "2026-11", value: 1.36, sessions: 7 },
    ],
    ride: [],
  },
}
