import { and, eq, isNotNull, lte, ne } from "drizzle-orm"
import { db } from "@/lib/db"
import { user } from "@/lib/db/schema"
export { shouldExpirePaidPlan } from "./entitlement-policy"

/**
 * Atomically reconciles a time-limited paid plan before it is used for access
 * or rendered to the user. Concurrent requests are safe: only the first one
 * can match the expired paid row.
 */
export async function reconcileExpiredPlan(userId: string, now = new Date()): Promise<boolean> {
  const [expired] = await db
    .update(user)
    .set({ plan: "free", planExpiresAt: null, updatedAt: now })
    .where(
      and(
        eq(user.id, userId),
        ne(user.plan, "free"),
        isNotNull(user.planExpiresAt),
        lte(user.planExpiresAt, now),
      ),
    )
    .returning({ id: user.id })

  return Boolean(expired)
}
