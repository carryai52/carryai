import { describe, expect, it } from "vitest"
import { normalizedPurchaseUrl } from "./checkout-url"
import { buildWhopCheckoutParams, buildWhopRequestOptions } from "./whop"

describe("Whop checkout configuration", () => {
  it("sends an explicit provider idempotency header", () => {
    expect(buildWhopRequestOptions("order-idempotent")).toEqual({
      idempotencyKey: "order-idempotent",
      headers: { "Idempotency-Key": "order-idempotent" },
    })
  })

  it("creates a local-currency one-time plan with defaults and crypto enabled", () => {
    const params = buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      companyId: "biz_aicarry",
      currency: "EUR",
      orderId: "order-123",
      productId: "plan-pro",
      userId: "user-456",
    })

    expect(params).toMatchObject({
      mode: "payment",
      currency: "eur",
      allow_promo_codes: false,
      redirect_url: "https://aicarry.online/billing/complete?orderId=order-123",
      metadata: {
        billing_order_id: "order-123",
        aicarry_user_id: "user-456",
        aicarry_product_id: "plan-pro",
        aicarry_checkout_mode: "local",
      },
      plan: {
        company_id: "biz_aicarry",
        currency: "eur",
        initial_price: 19,
        plan_type: "one_time",
        override_tax_type: "inclusive",
        force_create_new_plan: true,
        stock: 1,
        expiration_days: 30,
        product_id: "prod_Vwg4bhar7Mwjl",
        payment_method_configuration: {
          include_platform_defaults: true,
          enabled: [],
          disabled: [],
        },
      },
    })
  })

  it("does not expire token-pack purchases", () => {
    const params = buildWhopCheckoutParams({
      amount: 89,
      appBaseUrl: "https://aicarry.online/",
      companyId: "biz_aicarry",
      currency: "USD",
      orderId: "order-pack",
      productId: "tokens-100",
      userId: "user-pack",
    })

    expect(params.plan.expiration_days).toBeUndefined()
    expect(params.redirect_url).toBe("https://aicarry.online/billing/complete?orderId=order-pack")
  })

  it("uses an explicit crypto-only configuration for USD crypto checkout", () => {
    const params = buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "crypto",
      companyId: "biz_aicarry",
      cryptoEnabled: true,
      currency: "USD",
      orderId: "order-crypto",
      productId: "plan-pro",
      userId: "user-crypto",
    })

    expect(params.currency).toBe("usd")
    expect(params.metadata).toMatchObject({ aicarry_checkout_mode: "crypto" })
    expect(params.plan.payment_method_configuration).toEqual({
      include_platform_defaults: false,
      enabled: ["crypto"],
      disabled: [],
    })
  })

  it("adds crypto to platform defaults for a local USD checkout", () => {
    const params = buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "local",
      companyId: "biz_aicarry",
      cryptoEnabled: true,
      currency: "USD",
      orderId: "order-usd",
      productId: "plan-pro",
      userId: "user-usd",
    })
    expect(params.plan.payment_method_configuration?.enabled).toEqual(["crypto"])
    expect(params.plan.payment_method_configuration?.include_platform_defaults).toBe(true)
  })

  it("does not request crypto before the merchant Coinbase setup is enabled", () => {
    const params = buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "local",
      companyId: "biz_aicarry",
      currency: "USD",
      orderId: "order-usd-no-crypto",
      productId: "plan-pro",
      userId: "user-usd-no-crypto",
    })
    expect(params.plan.payment_method_configuration?.enabled).toEqual([])
    expect(() => buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "crypto",
      companyId: "biz_aicarry",
      currency: "USD",
      orderId: "order-disabled-crypto",
      productId: "plan-pro",
      userId: "user-disabled-crypto",
    })).toThrow("not enabled")
  })
})

describe("Whop hosted purchase URL", () => {
  it("accepts only HTTPS whop.com URLs and subdomains", () => {
    expect(normalizedPurchaseUrl("/checkout/plan_123")).toBe("https://whop.com/checkout/plan_123")
    expect(normalizedPurchaseUrl("https://checkout.whop.com/session/123")).toBe("https://checkout.whop.com/session/123")
    expect(() => normalizedPurchaseUrl("https://whop.com.evil.example/checkout")).toThrow("untrusted")
    expect(() => normalizedPurchaseUrl("http://whop.com/checkout")).toThrow("untrusted")
    expect(() => normalizedPurchaseUrl("https://user:pass@whop.com/checkout")).toThrow("untrusted")
  })
})
