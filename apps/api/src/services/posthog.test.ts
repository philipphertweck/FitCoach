import { Anthropic } from "@posthog/ai"
import { describe, expect, it, vi } from "vitest"

vi.mock("../env.js", () => ({
  env: { POSTHOG_API_KEY: undefined, POSTHOG_HOST: "https://eu.i.posthog.com" },
}))

import { posthog } from "./posthog.js"

const message = {
  id: "m",
  type: "message",
  role: "assistant",
  model: "m",
  content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
}

describe("posthog without POSTHOG_API_KEY", () => {
  it("lets non-streaming Claude calls succeed", async () => {
    const fetch = async () =>
      new Response(JSON.stringify(message), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    // fetch is a valid Anthropic SDK option that MonitoringAnthropicConfig doesn't re-declare
    const client = new Anthropic({ apiKey: "k", posthog, ...{ fetch } })

    const res = await client.messages.create({
      model: "m",
      max_tokens: 1,
      messages: [{ role: "user", content: "hi" }],
    })

    expect(res.content[0]).toEqual({ type: "text", text: "ok" })
  })
})
