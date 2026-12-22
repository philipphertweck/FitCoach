import type { MessageParam } from "@anthropic-ai/sdk/resources/messages/messages.js"
import { and, desc, eq, gte } from "drizzle-orm"
import type { DB } from "../db/index.js"
import { activities, userProfiles } from "../db/schema.js"
import { loadOverview } from "../services/plan/plan.js"
import { loadWellness, settledWellness } from "../services/wellness.js"
import {
  formatDistance,
  formatDuration,
  formatFormLabel,
  formatPlanSection,
  formatProfileSection,
  formatRecoverySection,
} from "./_format.js"
import { SYSTEM_PROMPT } from "./system.js"

/**
 * Builds the system prompt for a chat turn, including the athlete's profile and
 * recent training load so Claude always has full context even mid-conversation.
 */
export async function buildChatSystemPrompt(userId: string, db: DB): Promise<string> {
  const fourteenDaysAgo = new Date()
  fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14)

  const today = new Date().toISOString().slice(0, 10)
  const [recentActivities, overview, profileRows, wellnessRows] = await Promise.all([
    db
      .select()
      .from(activities)
      .where(and(eq(activities.userId, userId), gte(activities.startDate, fourteenDaysAgo)))
      .orderBy(desc(activities.startDate))
      .limit(10),
    loadOverview(db, userId, today),
    db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1),
    loadWellness(db, userId, today),
  ])

  const load = overview.load ?? { atl: 0, ctl: 0, tsb: 0 }
  const profile = profileRows[0] ?? null

  const contextLines: string[] = [
    `Today: ${today}`,
    "",
    ...formatProfileSection(profile),
    ...formatRecoverySection(settledWellness(wellnessRows, today), today),
    "## Current Training Load",
    `- ATL: ${load.atl} | CTL: ${load.ctl} | TSB: ${load.tsb} ${formatFormLabel(load.tsb)}`,
    "",
    ...formatPlanSection(overview.plan, today, 14),
    "## Recent Activities (last 14 days)",
  ]

  if (recentActivities.length === 0) {
    contextLines.push("No activities recorded.")
  } else {
    for (const a of recentActivities) {
      const parts = [`- ${a.startDate.toISOString().slice(0, 10)} ${a.sportType}`]
      if (a.durationSeconds) parts.push(formatDuration(a.durationSeconds))
      if (a.distanceMeters) parts.push(formatDistance(a.distanceMeters))
      if (a.averageHeartRate) parts.push(`${a.averageHeartRate} bpm`)
      contextLines.push(parts.join(" "))
    }
  }

  return `${SYSTEM_PROMPT}\n\n---\n\n${contextLines.join("\n")}`
}

export function buildChatMessages(
  history: Array<{ role: string; content: string }>
): MessageParam[] {
  return history.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }))
}
