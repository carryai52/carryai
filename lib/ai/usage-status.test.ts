import { describe, expect, it } from "vitest"
import { getApiUsageStatus } from "./usage-status"

describe("API key usage status", () => {
  it("distinguishes a recorded provider restriction from estimated daily exhaustion", () => {
    expect(getApiUsageStatus({ remaining: 1_499, rateLimited: true })).toBe("provider_limit_recorded")
    expect(getApiUsageStatus({ remaining: 0, rateLimited: true })).toBe("estimated_daily_exhausted")
    expect(getApiUsageStatus({ remaining: 1_499, rateLimited: false })).toBe("active")
  })
})
