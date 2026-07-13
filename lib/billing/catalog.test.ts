import { describe, expect, it } from "vitest"
import { canPurchasePlan, PLAN_CATALOG } from "./catalog"

describe("billing catalog", () => {
  it("never routes the free plan through checkout", () => {
    const free = PLAN_CATALOG.find((plan) => plan.id === "free")!
    expect(canPurchasePlan(free, "pro")).toBe(false)
  })

  it("does not sell the user's current paid plan again", () => {
    const pro = PLAN_CATALOG.find((plan) => plan.id === "pro")!
    expect(canPurchasePlan(pro, "pro")).toBe(false)
    expect(canPurchasePlan(pro, "free")).toBe(true)
  })

  it("does not offer an active High user a Pro downgrade", () => {
    const pro = PLAN_CATALOG.find((plan) => plan.id === "pro")!
    const high = PLAN_CATALOG.find((plan) => plan.id === "high")!
    expect(canPurchasePlan(pro, "high")).toBe(false)
    expect(canPurchasePlan(high, "pro")).toBe(true)
  })
})
