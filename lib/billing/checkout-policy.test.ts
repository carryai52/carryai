import { describe, expect, it } from "vitest"
import { CURRENT_WHOP_CHECKOUT_POLICY_VERSION, isCurrentWhopCheckoutPolicy } from "./checkout-policy"

describe("Whop checkout policy version", () => {
  it("accepts only the current policy and keeps every older checkout legacy", () => {
    expect(CURRENT_WHOP_CHECKOUT_POLICY_VERSION).toBe(2)
    expect(isCurrentWhopCheckoutPolicy(2)).toBe(true)
    expect(isCurrentWhopCheckoutPolicy(1)).toBe(false)
    expect(isCurrentWhopCheckoutPolicy(undefined)).toBe(false)
  })
})
