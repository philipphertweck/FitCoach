import { PostHog } from "posthog-node"
import { env } from "../env.js"

// Always a client: @posthog/ai dereferences it on every Claude call, so without a key it is disabled, not null.
export const posthog = new PostHog(env.POSTHOG_API_KEY ?? "disabled", {
  host: env.POSTHOG_HOST,
  flushAt: 1,
  flushInterval: 0,
  disabled: !env.POSTHOG_API_KEY,
})
