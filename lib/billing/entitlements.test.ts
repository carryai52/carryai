import { describe, expect, it } from "vitest"
import { shouldBlockPlanReplacement, shouldExpirePaidPlan } from "./entitlement-policy"

describe("paid-plan expiration", () => {
  const now = new Date("2026-07-14T10:00:00.000Z")

  it("expires a paid plan at or after its deadline", () => {
    expect(shouldExpirePaidPlan("pro", new Date("2026-07-14T09:59:59.000Z"), now)).toBe(true)
    expect(shouldExpirePaidPlan("high", new Date("2026-07-14T10:00:00.000Z"), now)).toBe(true)
  })

  it("preserves free, unbounded, and still-active plans", () => {
    expect(shouldExpirePaidPlan("free", new Date("2026-07-14T09:00:00.000Z"), now)).toBe(false)
    expect(shouldExpirePaidPlan("pro", null, now)).toBe(false)
    expect(shouldExpirePaidPlan("pro", new Date("2026-07-14T10:00:01.000Z"), now)).toBe(false)
  })

  it("blocks a second paid plan while the current entitlement is active", () => {
    expect(shouldBlockPlanReplacement("high", new Date("2026-07-15T10:00:00.000Z"), now)).toBe(true)
    expect(shouldBlockPlanReplacement("high", null, now)).toBe(true)
    expect(shouldBlockPlanReplacement("pro", new Date("2026-07-15T10:00:00.000Z"), now)).toBe(true)
    expect(shouldBlockPlanReplacement("high", new Date("2026-07-14T09:00:00.000Z"), now)).toBe(false)
    expect(shouldBlockPlanReplacement("free", null, now)).toBe(false)
  })
})
