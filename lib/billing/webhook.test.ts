import { describe, expect, it, vi } from "vitest"
import { isCryptoPaymentMethodType, parsePaymentSucceeded, verifyWhopWebhook } from "./webhook"

const rawBody = '{"id":"evt_1","type":"payment.succeeded"}'

describe("Whop webhook verification", () => {
  it("passes the untouched raw body and request headers to the SDK", () => {
    const unwrap = vi.fn(() => ({ id: "evt_1", type: "payment.succeeded" }))
    const headers = { "webhook-id": "msg_1", "webhook-signature": "v1,signed", "webhook-timestamp": "123" }

    expect(verifyWhopWebhook(rawBody, headers, unwrap)).toEqual({ id: "evt_1", type: "payment.succeeded" })
    expect(unwrap).toHaveBeenCalledWith(rawBody, { headers })
  })

  it("fails closed when the SDK rejects the signature", () => {
    const unwrap = vi.fn(() => {
      throw new Error("invalid signature")
    })

    expect(() => verifyWhopWebhook(rawBody, {}, unwrap)).toThrow("invalid signature")
  })
})

describe("payment.succeeded contract", () => {
  it("extracts trusted fulfillment coordinates from payment metadata", () => {
    expect(
      parsePaymentSucceeded({
        id: "evt_1",
        type: "payment.succeeded",
        data: {
          id: "pay_1",
          status: "paid",
          subtotal: 17,
          total: 19,
          currency: "eur",
          payment_method_type: "card",
          checkout_configuration_id: "ch_1",
          metadata: {
            billing_order_id: "order-123",
            aicarry_user_id: "user-456",
            aicarry_product_id: "plan-pro",
            aicarry_checkout_mode: "local",
            aicarry_auto_renew: false,
          },
          plan: { id: "plan_whop_1" },
          product: { id: "prod_Vwg4bhar7Mwjl" },
        },
      }),
    ).toEqual({
      amount: 19,
      autoRenew: false,
      checkoutConfigurationId: "ch_1",
      checkoutMode: "local",
      currency: "EUR",
      eventId: "evt_1",
      orderId: "order-123",
      paymentMethodType: "card",
      paymentId: "pay_1",
      productId: "plan-pro",
      userId: "user-456",
      whopPlanId: "plan_whop_1",
      whopProductId: "prod_Vwg4bhar7Mwjl",
    })
  })

  it("marks renewal payments using immutable checkout metadata", () => {
    expect(
      parsePaymentSucceeded({
        id: "evt_renewal",
        type: "payment.succeeded",
        data: {
          id: "pay_renewal",
          status: "paid",
          total: 9_990,
          currency: "kzt",
          payment_method_type: "card",
          checkout_configuration_id: "ch_renewal",
          metadata: {
            billing_order_id: "order-renewal",
            aicarry_user_id: "user-renewal",
            aicarry_product_id: "plan-pro",
            aicarry_checkout_mode: "local",
            aicarry_auto_renew: "true",
          },
          plan: { id: "plan_renewal" },
          product: { id: "prod_Vwg4bhar7Mwjl" },
        },
      }).autoRenew,
    ).toBe(true)
  })

  it("still fulfills a signed payment from a historical crypto checkout URL", () => {
    expect(parsePaymentSucceeded({
      id: "evt_historical_crypto",
      type: "payment.succeeded",
      data: {
        id: "pay_historical_crypto",
        status: "paid",
        total: 19,
        currency: "usd",
        payment_method_type: "coinbase",
        checkout_configuration_id: "ch_historical_crypto",
        metadata: {
          billing_order_id: "order-historical-crypto",
          aicarry_user_id: "user-historical-crypto",
          aicarry_product_id: "plan-pro",
          aicarry_checkout_mode: "crypto",
          aicarry_auto_renew: "false",
        },
        plan: { id: "plan_historical_crypto" },
        product: { id: "prod_Vwg4bhar7Mwjl" },
      },
    }).checkoutMode).toBe("crypto")
  })

  it("rejects malformed or non-paid events before fulfillment", () => {
    expect(() =>
      parsePaymentSucceeded({
        id: "evt_2",
        type: "payment.succeeded",
        data: { id: "pay_2", status: "open", metadata: {} },
      }),
    ).toThrow("invalid_payment_event")
  })

  it("accepts every Whop crypto rail emitted by crypto checkout", () => {
    expect(isCryptoPaymentMethodType("crypto")).toBe(true)
    expect(isCryptoPaymentMethodType("coinbase")).toBe(true)
    expect(isCryptoPaymentMethodType("coinflow")).toBe(true)
    expect(isCryptoPaymentMethodType("card")).toBe(false)
    expect(isCryptoPaymentMethodType(null)).toBe(false)
  })
})
