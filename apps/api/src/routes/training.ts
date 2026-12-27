import {
  CreatePlanSchema,
  DayChangeSchema,
  EventInputSchema,
  FeelingSchema,
  FtpSchema,
  SetTimeOffSchema,
} from "@fitcoach/shared"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"
import { db } from "../db/index.js"
import { authMiddleware } from "../middleware/auth.js"
import { loadAnalysis } from "../services/analysis.js"
import { saveFtp } from "../services/athlete.js"
import {
  deleteEvent,
  listEvents,
  parseEventFile,
  readEventLink,
  saveEvents,
} from "../services/events.js"
import {
  changeDay,
  createPlan,
  deletePlan,
  isNow,
  loadOverview,
  rateWorkout,
  setTimeOff,
} from "../services/plan/plan.js"
import { saveFeeling } from "../services/wellness.js"

const today = z.iso.date().refine(isNow, "Date must be today")
const dateQuery = { querystring: z.object({ date: today }) }
const byId = { params: z.object({ id: z.uuid() }) }

// Fastify plugin convention (as in the other route files): async without await is intended.
const trainingRoutes: FastifyPluginAsyncZod = async (fastify) /* NOSONAR */ => {
  fastify.addHook("preHandler", authMiddleware)

  fastify.get("/training/overview", { schema: dateQuery }, (request) =>
    loadOverview(db, request.user.sub, request.query.date)
  )

  fastify.get("/training/analysis", { schema: dateQuery }, (request) =>
    loadAnalysis(db, request.user.sub, request.query.date)
  )

  fastify.post(
    "/training/plan",
    { schema: { body: CreatePlanSchema.refine((b) => isNow(b.date), "Date must be today") } },
    async (request) => {
      await createPlan(db, request.user.sub, request.body)
      return loadOverview(db, request.user.sub, request.body.date)
    }
  )

  fastify.delete("/training/plan", async (request) => {
    await deletePlan(db, request.user.sub)
    return { ok: true }
  })

  fastify.put(
    "/training/plan/day",
    { schema: { body: DayChangeSchema.refine((b) => isNow(b.date), "Date must be today") } },
    async (request, reply) => {
      if (!(await changeDay(db, request.user.sub, request.body)))
        return reply.code(404).send({ error: "No training plan" })
      return loadOverview(db, request.user.sub, request.body.date)
    }
  )

  fastify.put(
    "/training/plan/time-off",
    { schema: { body: SetTimeOffSchema.refine((b) => isNow(b.date), "Date must be today") } },
    async (request, reply) => {
      if (!(await setTimeOff(db, request.user.sub, request.body.timeOff)))
        return reply.code(404).send({ error: "No training plan" })
      return loadOverview(db, request.user.sub, request.body.date)
    }
  )

  fastify.put(
    "/training/feeling",
    { schema: { body: FeelingSchema.refine((b) => isNow(b.date), "Date must be today") } },
    async (request) => {
      const { date, feeling } = request.body
      await saveFeeling(db, request.user.sub, date, feeling)
      return loadOverview(db, request.user.sub, date)
    }
  )

  fastify.put(
    "/training/ftp",
    { schema: { body: FtpSchema.refine((b) => isNow(b.date), "Date must be today") } },
    async (request) => {
      await saveFtp(db, request.user.sub, request.body.watts)
      return loadOverview(db, request.user.sub, request.body.date)
    }
  )

  fastify.put(
    "/training/workouts/:id/rating",
    { schema: { ...byId, body: z.object({ rating: z.number().int().min(1).max(3) }) } },
    async (request, reply) => {
      if (!(await rateWorkout(db, request.user.sub, request.params.id, request.body.rating)))
        return reply.code(404).send({ error: "Workout not found" })
      return { ok: true }
    }
  )

  fastify.get("/events", { schema: dateQuery }, async (request) => ({
    events: await listEvents(db, request.user.sub, request.query.date),
  }))

  fastify.post("/events", { schema: { body: EventInputSchema } }, async (request) => ({
    saved: await saveEvents(db, request.user.sub, [request.body]),
  }))

  fastify.post(
    "/events/import",
    { schema: { body: z.object({ content: z.string().min(1).max(900_000) }) } },
    async (request) => ({
      saved: await saveEvents(db, request.user.sub, parseEventFile(request.body.content)),
    })
  )

  // Only reads the page; the user checks the result and saves it with POST /events.
  fastify.post(
    "/events/read-link",
    { schema: { body: z.object({ url: z.url({ protocol: /^https$/ }).max(1000) }) } },
    async (request) => ({ event: await readEventLink(request.body.url) })
  )

  fastify.delete("/events/:id", { schema: byId }, async (request) => {
    await deleteEvent(db, request.user.sub, request.params.id)
    return { ok: true }
  })
}

export default trainingRoutes
