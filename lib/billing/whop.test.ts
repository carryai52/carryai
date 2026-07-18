import { describe, expect, it } from "vitest"
import { normalizedPurchaseUrl } from "./checkout-url"
import { buildWhopCheckoutParams, buildWhopRequestOptions, isExpectedWhopCheckout, selectExistingWhopCheckout } from "./whop"

describe("Whop checkout configuration", () => {
  it("sends an explicit provider idempotency header", () => {
    expect(buildWhopRequestOptions("order-idempotent")).toEqual({
      idempotencyKey: "order-idempotent",
      headers: { "Idempotency-Key": "order-idempotent" },
    })
  })

  it("creates a branded local-currency checkout and explicitly removes crypto", () => {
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
      checkout_styling: {
        background_color: "#f7f7f5",
        border_style: "rounded",
        button_color: "#0a0a0a",
        font_family: "system",
      },
      metadata: {
        billing_order_id: "order-123",
        aicarry_user_id: "user-456",
        aicarry_product_id: "plan-pro",
        aicarry_checkout_mode: "local",
        aicarry_checkout_policy_version: "2",
      },
      plan: {
        company_id: "biz_aicarry",
        currency: "eur",
        initial_price: 19,
        plan_type: "one_time",
        override_tax_type: "inclusive",
        force_create_new_plan: true,
        image: { id: "file_vYNBmcZlrqR7V" },
        stock: 1,
        expiration_days: 30,
        product_id: "prod_Vwg4bhar7Mwjl",
        payment_method_configuration: {
          include_platform_defaults: true,
          enabled: [],
          disabled: ["crypto"],
        },
      },
    })
  })

  it("shows the selected interface language in the hosted order summary", () => {
    const params = buildWhopCheckoutParams({
      amount: 4_990,
      appBaseUrl: "https://aicarry.online",
      companyId: "biz_aicarry",
      currency: "KZT",
      locale: "ru",
      orderId: "order-russian-copy",
      productId: "tokens-10",
      userId: "user-russian-copy",
    })

    expect(params.metadata).toMatchObject({ aicarry_locale: "ru" })
    expect(params.plan.title).toBe("AiCarry — 10 токенов")
    expect(params.plan.description).toBe("10 токенов для спортивного анализа будут добавлены на ваш баланс AiCarry.")
  })

  it("accepts Whop's payment-mode response where top-level currency is null", () => {
    expect(isExpectedWhopCheckout({
      company_id: "biz_aicarry",
      currency: null,
      mode: "payment",
      plan: {
        billing_period: null,
        currency: "kzt",
        expiration_days: 30,
        id: "plan-real-response",
        initial_price: 9_990,
        plan_type: "one_time",
        renewal_price: 0,
      },
    }, {
      amount: 9_990,
      autoRenew: false,
      companyId: "biz_aicarry",
      currency: "KZT",
      productId: "plan-pro",
    })).toBe(true)
  })

  it("creates a 30-day renewal plan without double-charging the first cycle", () => {
    const params = buildWhopCheckoutParams({
      amount: 9_990,
      appBaseUrl: "https://aicarry.online",
      autoRenew: true,
      companyId: "biz_aicarry",
      currency: "KZT",
      orderId: "order-renewal",
      productId: "plan-pro",
      userId: "user-renewal",
    })

    expect(params.metadata).toMatchObject({ aicarry_auto_renew: "true" })
    expect(params.plan).toMatchObject({
      billing_period: 30,
      initial_price: 0,
      plan_type: "renewal",
      renewal_price: 9_990,
    })
    expect(params.plan.expiration_days).toBeUndefined()
    expect(params.plan.payment_method_configuration).toEqual({
      include_platform_defaults: true,
      enabled: [],
      disabled: ["crypto"],
    })
  })

  it("recovers the provider checkout created by an ambiguous earlier attempt", () => {
    const wrongOrder = {
      company_id: "biz_aicarry",
      metadata: { billing_order_id: "other-order" },
      mode: "payment",
      plan: { billing_period: null, currency: "kzt", expiration_days: 30, id: "plan-wrong", initial_price: 9_990, plan_type: "one_time", renewal_price: 0 },
    }
    const existing = {
      company_id: "biz_aicarry",
      mode: "payment",
      metadata: {
        billing_order_id: "order-retry",
        aicarry_user_id: "user-retry",
        aicarry_product_id: "plan-pro",
        aicarry_checkout_mode: "local",
        aicarry_auto_renew: "false",
        aicarry_checkout_policy_version: "2",
      },
      plan: { billing_period: null, currency: "kzt", expiration_days: 30, id: "plan-existing", initial_price: 9_990, plan_type: "one_time", renewal_price: 0 },
    }

    expect(selectExistingWhopCheckout([wrongOrder, existing], {
      amount: 9_990,
      autoRenew: false,
      checkoutMode: "local",
      companyId: "biz_aicarry",
      currency: "KZT",
      locale: "en",
      orderId: "order-retry",
      productId: "plan-pro",
      userId: "user-retry",
    })).toBe(existing)
  })

  it("never recovers a provider checkout created under a legacy policy", () => {
    const legacy = {
      company_id: "biz_aicarry",
      mode: "payment",
      metadata: {
        billing_order_id: "order-retry",
        aicarry_user_id: "user-retry",
        aicarry_product_id: "plan-pro",
        aicarry_checkout_mode: "local",
        aicarry_auto_renew: "false",
      },
      plan: { billing_period: null, currency: "kzt", expiration_days: 30, id: "plan-legacy", initial_price: 9_990, plan_type: "one_time", renewal_price: 0 },
    }

    expect(selectExistingWhopCheckout([legacy], {
      amount: 9_990,
      autoRenew: false,
      checkoutMode: "local",
      companyId: "biz_aicarry",
      currency: "KZT",
      locale: "en",
      orderId: "order-retry",
      productId: "plan-pro",
      userId: "user-retry",
    })).toBeNull()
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

  it("does not expose crypto even on a one-time USD checkout", () => {
    const params = buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "local",
      companyId: "biz_aicarry",
      currency: "USD",
      orderId: "order-usd",
      productId: "plan-pro",
      userId: "user-usd",
    })
    expect(params.plan.payment_method_configuration?.enabled).toEqual([])
    expect(params.plan.payment_method_configuration?.disabled).toEqual(["crypto"])
    expect(params.plan.payment_method_configuration?.include_platform_defaults).toBe(true)
    expect(() => buildWhopCheckoutParams({
      amount: 19,
      appBaseUrl: "https://aicarry.online",
      checkoutMode: "crypto",
      companyId: "biz_aicarry",
      currency: "USD",
      orderId: "order-disabled-crypto",
      productId: "plan-pro",
      userId: "user-disabled-crypto",
    })).toThrow("disabled")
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
