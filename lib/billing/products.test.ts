import { describe, expect, it } from "vitest"
import { BILLING_PRODUCTS, CHECKOUT_MODES, PAID_PRODUCT_IDS, isCheckoutMode, isPaidProductId } from "./products"

describe("paid billing products", () => {
  it("exposes only the canonical paid SKUs", () => {
    expect(PAID_PRODUCT_IDS).toEqual([
      "plan-pro",
      "plan-high",
      "tokens-10",
      "tokens-50",
      "tokens-100",
    ])
    expect(isPaidProductId("plan-free")).toBe(false)
    expect(isPaidProductId("plan-pro")).toBe(true)
    expect(CHECKOUT_MODES).toEqual(["local"])
    expect(isCheckoutMode("local")).toBe(true)
    expect(isCheckoutMode("crypto")).toBe(true)
    expect(isCheckoutMode("card")).toBe(false)
  })

  it("grants the configured tokens and 30-day access only for plans", () => {
    expect(BILLING_PRODUCTS["plan-pro"]).toMatchObject({ kind: "plan", plan: "pro", tokenGrant: 50, accessDays: 30, whopProductId: "prod_Vwg4bhar7Mwjl" })
    expect(BILLING_PRODUCTS["plan-high"]).toMatchObject({ kind: "plan", plan: "high", tokenGrant: 100, accessDays: 30, whopProductId: "prod_NsStFm9HFWhCI" })
    expect(BILLING_PRODUCTS["tokens-10"]).toMatchObject({ kind: "tokens", tokenGrant: 10, accessDays: null, whopProductId: "prod_c6h5h5hlw6Uiv" })
    expect(BILLING_PRODUCTS["tokens-50"]).toMatchObject({ kind: "tokens", tokenGrant: 50, accessDays: null, whopProductId: "prod_QgfGik1mZ2MJ3" })
    expect(BILLING_PRODUCTS["tokens-100"]).toMatchObject({ kind: "tokens", tokenGrant: 100, accessDays: null, whopProductId: "prod_60ppBW7haqZFz" })
  })
})
