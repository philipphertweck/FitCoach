import { WellnessMetricSchema, WellnessPeriodSchema } from "@fitcoach/shared"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"
import { db } from "../db/index.js"
import type { DailyWellness } from "../db/schema.js"
import { authMiddleware } from "../middleware/auth.js"
import { recapDateSchema } from "../services/daily-recap.js"
import { computeNormals, loadHistory } from "../services/wellness-stats.js"
import { loadWellness } from "../services/wellness.js"

type WellnessDay = Omit<DailyWellness, "id" | "userId" | "updatedAt">

const toDay = ({ id: _i, userId: _u, updatedAt: _t, ...day }: DailyWellness): WellnessDay => day

// Fastify plugin convention (as in the other route files): async without await is intended.
const wellnessRoutes: FastifyPluginAsyncZod = async (fastify) /* NOSONAR */ => {
  fastify.addHook("preHandler", authMiddleware)

  fastify.get("/wellness", { schema: { querystring: recapDateSchema } }, async (request) => {
    const { date } = request.query
    const [rows, normalRows] = await Promise.all([
      loadWellness(db, request.user.sub, date),
      loadWellness(db, request.user.sub, date, 60),
    ])
    const days = rows.map(toDay)
    return {
      today: days.find((d) => d.date === date) ?? null,
      days,
      normals: computeNormals(normalRows),
    }
  })

  fastify.get(
    "/wellness/history",
    {
      schema: {
        querystring: z.object({
          metric: WellnessMetricSchema,
          period: WellnessPeriodSchema,
          date: z.iso.date(),
        }),
      },
    },
    async (request) => {
      const { metric, period, date } = request.query
      const { sd: _sd, ...history } = await loadHistory(db, request.user.sub, metric, period, date)
      return history
    }
  )
}

export default wellnessRoutes
