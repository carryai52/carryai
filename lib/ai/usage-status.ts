export type ApiUsageStatus = "active" | "provider_limit_recorded" | "estimated_daily_exhausted"

export function getApiUsageStatus(input: Readonly<{ remaining: number | null; rateLimited: boolean }>): ApiUsageStatus {
  if (input.remaining !== null && input.remaining <= 0) return "estimated_daily_exhausted"
  if (input.rateLimited) return "provider_limit_recorded"
  return "active"
}
