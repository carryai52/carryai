import { describe, expect, it } from "vitest"
import { canPurchasePlan, PLAN_CATALOG } from "./catalog"

describe("billing catalog", () => {
  it("never routes the free plan through checkout", () => {
    const free = PLAN_CATALOG.find((plan) => plan.id === "free")!
    expect(canPurchasePlan(free, "pro")).toBe(false)
  })

  it("only offers a paid plan when the user has no active paid plan", () => {
    const pro = PLAN_CATALOG.find((plan) => plan.id === "pro")!
    const high = PLAN_CATALOG.find((plan) => plan.id === "high")!
    expect(canPurchasePlan(pro, "pro")).toBe(false)
    expect(canPurchasePlan(pro, "free")).toBe(true)
    expect(canPurchasePlan(pro, "high")).toBe(false)
    expect(canPurchasePlan(high, "pro")).toBe(false)
    expect(canPurchasePlan(high, "free")).toBe(true)
  })
})
