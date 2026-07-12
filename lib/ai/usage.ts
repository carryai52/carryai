import { db } from "@/lib/db"
import { apiUsage } from "@/lib/db/schema"
import { sql } from "drizzle-orm"

/**
 * Records one request against a provider API key in the api_usage table.
 * Fire-and-forget: failures here must never break the chat pipeline.
 */
export function trackApiUsage(opts: { provider: string; keyLabel: string; error?: boolean; rateLimited?: boolean }) {
  const { provider, keyLabel, error = false, rateLimited = false } = opts
  db.insert(apiUsage)
    .values({
      provider,
      keyLabel,
      requests: 1,
      errors: error ? 1 : 0,
      rateLimited,
    })
    .onConflictDoUpdate({
      target: [apiUsage.provider, apiUsage.keyLabel, apiUsage.date],
      set: {
        requests: sql`${apiUsage.requests} + 1`,
        errors: sql`${apiUsage.errors} + ${error ? 1 : 0}`,
        rateLimited: sql`${apiUsage.rateLimited} OR ${rateLimited}`,
      },
    })
    .catch((e) => console.error("[carryai] trackApiUsage failed:", e instanceof Error ? e.message : e))
}

/** Known daily limits per provider key (free tiers), for the admin dashboard. */
export const PROVIDER_DAILY_LIMITS: Record<string, number> = {
  groq: 14400,
  gemini: 1500,
  openrouter: 50,
}
