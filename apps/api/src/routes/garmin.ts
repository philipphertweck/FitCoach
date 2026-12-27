import { and, eq } from "drizzle-orm"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"
import { db } from "../db/index.js"
import { apiKeys, garminSync } from "../db/schema.js"
import { authMiddleware } from "../middleware/auth.js"
import { GarminError, exchangeKey } from "../services/garmin/client.js"
import { loadGarminClient } from "../services/garmin/load-client.js"
import { garminProfileSchema, loadGarminProfile } from "../services/garmin/profile.js"
import {
  connectGarmin,
  garminStatusSchema,
  getGarminStatus,
  syncIfDue,
} from "../services/garmin/sync.js"

const errorSchema = z.object({ error: z.string() })

const garminFailure = (e: unknown) => {
  const error = e instanceof GarminError ? e.code : "garmin_unavailable"
  return { status: error === "key_invalid" ? (400 as const) : (502 as const), error }
}

// Fastify plugin convention (as in the other route files): async without await is intended.
const garminRoutes: FastifyPluginAsyncZod = async (fastify) /* NOSONAR */ => {
  fastify.addHook("preHandler", authMiddleware)

  fastify.post(
    "/garmin/connect",
    {
      schema: {
        body: z.object({ key: z.string().trim().min(10).max(4000) }),
        response: { 200: garminStatusSchema, 400: errorSchema, 502: errorSchema },
      },
    },
    async (request, reply) => {
      const userId = request.user.sub
      const { key } = request.body
      let keyExpiresAt: Date | null
      try {
        ;({ keyExpiresAt } = await exchangeKey(key))
      } catch (e) {
        const { status, error } = garminFailure(e)
        return reply.code(status).send({ error })
      }
      return connectGarmin(db, userId, key, keyExpiresAt)
    }
  )

  fastify.get(
    "/garmin/status",
    { schema: { response: { 200: garminStatusSchema } } },
    async (request) => getGarminStatus(db, request.user.sub)
  )

  fastify.get(
    "/garmin/profile",
    {
      schema: {
        querystring: z.object({ date: z.iso.date() }),
        response: { 200: garminProfileSchema, 400: errorSchema, 502: errorSchema },
      },
    },
    async (request, reply) => {
      const client = await loadGarminClient(db, request.user.sub)
      if (!client) return reply.code(400).send({ error: "not_connected" })
      try {
        return await loadGarminProfile(client, request.query.date)
      } catch (e) {
        const { status, error } = garminFailure(e)
        return reply.code(status).send({ error })
      }
    }
  )

  fastify.post(
    "/garmin/sync",
    {
      schema: {
        body: z.object({ force: z.boolean().default(false) }).nullish(),
        response: { 200: garminStatusSchema, 400: errorSchema },
      },
    },
    async (request, reply) => {
      const userId = request.user.sub
      const current = await getGarminStatus(db, userId)
      if (!current.connected) return reply.code(400).send({ error: "not_connected" })
      return syncIfDue(db, userId, request.body?.force ?? false)
    }
  )

  fastify.delete(
    "/garmin/key",
    { schema: { response: { 200: z.object({ ok: z.boolean() }) } } },
    async (request) => {
      const userId = request.user.sub
      await db.transaction(async (tx) => {
        await tx
          .delete(apiKeys)
          .where(and(eq(apiKeys.userId, userId), eq(apiKeys.provider, "garmin")))
        await tx.delete(garminSync).where(eq(garminSync.userId, userId))
      })
      return { ok: true }
    }
  )
}

export default garminRoutes
