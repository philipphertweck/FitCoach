import type { PlanGoalEvent, PlanLevel, PlanWeek } from "@fitcoach/shared"
import { shiftDate } from "../athlete.js"
import { type EngineEvent, mondayOf } from "./engine.js"

/**
 * Own 0–50 scale over fitness (42-day load), so that the plan can say where it leads. It starts at 0
 * so that half the level is half the fitness; 50 is about what professionals reach (load 155).
 * All numbers in this file are rules of thumb, and the app says so.
 */
export const levelOf = (fitness: number) =>
  Math.round(Math.min(50, Math.max(0, fitness / 3.1)) * 10) / 10

/** Fitness that carries well through an event: about 50 for five hours, more to race it. */
export const targetFitness = (hours: number, level: PlanLevel) =>
  22 + 13 * Math.sqrt(Math.min(24, hours)) + (level === "competitive" ? 12 : 0)

/** Average load of a training hour in a plan with mostly easy sessions. */
const LOAD_PER_HOUR = 55

/** Adds to each event what it asks for and what the plan leads to: the best of its last five weeks. */
export function goalLevels(
  events: EngineEvent[],
  level: PlanLevel,
  weeks: Pick<PlanWeek, "start" | "fitness">[],
  today: string,
  fitness: number
): PlanGoalEvent[] {
  return events.map((e) => {
    const target = targetFitness(e.hours, level)
    const raceWeek = mondayOf(e.date)
    const from = shiftDate(raceWeek, -28)
    const last = weeks.filter((w) => w.start >= from && w.start <= raceWeek)
    if (from <= today) last.push({ start: today, fitness })
    return {
      ...e,
      targetLevel: levelOf(target),
      expectedLevel: e.date < today ? null : levelOf(Math.max(0, ...last.map((w) => w.fitness))),
      targetHours: Math.round(((target * 7) / LOAD_PER_HOUR) * 2) / 2,
    }
  })
}
