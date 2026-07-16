export function shouldExpirePaidPlan(plan: string, planExpiresAt: Date | null, now = new Date()): boolean {
  return plan !== "free" && planExpiresAt !== null && planExpiresAt.getTime() <= now.getTime()
}

export function isActivePaidPlan(plan: string, planExpiresAt: Date | null, now = new Date()): boolean {
  return plan !== "free" && (planExpiresAt === null || planExpiresAt.getTime() > now.getTime())
}

export function shouldBlockPlanReplacement(
  currentPlan: string,
  planExpiresAt: Date | null,
  now = new Date(),
): boolean {
  return isActivePaidPlan(currentPlan, planExpiresAt, now)
}
