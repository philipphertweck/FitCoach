import cookie from "@fastify/cookie"
import bcrypt from "bcryptjs"
import Fastify from "fastify"
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod"
import { beforeAll, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  user: { id: "u1", email: "athlete@example.com", passwordHash: "" },
  env: {
    NODE_ENV: "production",
    FRONTEND_URL: "http://localhost:3001",
    JWT_SECRET: "x".repeat(32),
  },
}))

vi.mock("../db/index.js", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [h.user] }) }) }) },
}))
vi.mock("../env.js", () => ({ env: h.env }))

async function loginCookie(frontendUrl: string): Promise<string> {
  h.env.FRONTEND_URL = frontendUrl
  vi.resetModules() // cookie options are computed at import time
  const { default: authRoutes } = await import("./auth.js")
  const f = Fastify()
  f.setValidatorCompiler(validatorCompiler)
  f.setSerializerCompiler(serializerCompiler)
  await f.register(cookie)
  await f.register(authRoutes)
  const res = await f.inject({
    method: "POST",
    url: "/auth/login",
    payload: { email: "athlete@example.com", password: "secret-pw" },
  })
  expect(res.statusCode).toBe(200)
  return String(res.headers["set-cookie"])
}

describe("session cookie Secure flag", () => {
  beforeAll(async () => {
    h.user.passwordHash = await bcrypt.hash("secret-pw", 4)
  })

  // Safari drops Secure cookies on http://localhost, so the Docker quick start (NODE_ENV=production) must not set it
  it("is not Secure when the frontend is served over http", async () => {
    expect(await loginCookie("http://localhost:3001")).not.toMatch(/;\s*Secure/i)
  })

  it("is Secure when the frontend is served over https", async () => {
    expect(await loginCookie("https://fitcoach.example.com")).toMatch(/;\s*Secure/i)
  })
})
