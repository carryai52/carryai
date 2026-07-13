export function shouldExpirePaidPlan(plan: string, planExpiresAt: Date | null, now = new Date()): boolean {
  return plan !== "free" && planExpiresAt !== null && planExpiresAt.getTime() <= now.getTime()
}

export function isActivePaidPlan(plan: string, planExpiresAt: Date | null, now = new Date()): boolean {
  return plan !== "free" && (planExpiresAt === null || planExpiresAt.getTime() > now.getTime())
}

export function shouldBlockPlanDowngrade(
  currentPlan: string,
  planExpiresAt: Date | null,
  requestedPlan: "pro" | "high",
  now = new Date(),
): boolean {
  return requestedPlan === "pro" && currentPlan === "high" && isActivePaidPlan(currentPlan, planExpiresAt, now)
}
