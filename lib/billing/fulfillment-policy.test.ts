import { describe, expect, it } from "vitest"
import { classifyOrderPayment, isExactLedgerDuplicate, resolvePlanEntitlementAfterPurchase } from "./fulfillment-policy"

describe("fulfillment entitlement policy", () => {
  const fulfilledAt = new Date("2026-07-14T10:00:00.000Z")

  it("grants Pro without extending an active High term", () => {
    const highExpiry = new Date("2026-08-01T10:00:00.000Z")
    expect(
      resolvePlanEntitlementAfterPurchase({
        accessDays: 30,
        currentPlan: "high",
        currentPlanExpiresAt: highExpiry,
        fulfilledAt,
        purchasedPlan: "pro",
      }),
    ).toEqual({ plan: "high", planExpiresAt: highExpiry })
  })

  it("preserves an unbounded active High term after a Pro payment", () => {
    expect(
      resolvePlanEntitlementAfterPurchase({
        accessDays: 30,
        currentPlan: "high",
        currentPlanExpiresAt: null,
        fulfilledAt,
        purchasedPlan: "pro",
      }),
    ).toEqual({ plan: "high", planExpiresAt: null })
  })

  it("starts Pro normally when the previous High term expired", () => {
    expect(
      resolvePlanEntitlementAfterPurchase({
        accessDays: 30,
        currentPlan: "high",
        currentPlanExpiresAt: new Date("2026-07-14T09:59:59.000Z"),
        fulfilledAt,
        purchasedPlan: "pro",
      }),
    ).toEqual({ plan: "pro", planExpiresAt: new Date("2026-08-13T10:00:00.000Z") })
  })

  it("makes simultaneous Pro and High purchases converge regardless of webhook order", () => {
    const proFirst = resolvePlanEntitlementAfterPurchase({
      accessDays: 30,
      currentPlan: "free",
      currentPlanExpiresAt: null,
      fulfilledAt,
      purchasedPlan: "pro",
    })
    const highAfterPro = resolvePlanEntitlementAfterPurchase({
      accessDays: 30,
      currentPlan: proFirst.plan,
      currentPlanExpiresAt: proFirst.planExpiresAt,
      fulfilledAt,
      purchasedPlan: "high",
    })

    const highFirst = resolvePlanEntitlementAfterPurchase({
      accessDays: 30,
      currentPlan: "free",
      currentPlanExpiresAt: null,
      fulfilledAt,
      purchasedPlan: "high",
    })
    const proAfterHigh = resolvePlanEntitlementAfterPurchase({
      accessDays: 30,
      currentPlan: highFirst.plan,
      currentPlanExpiresAt: highFirst.planExpiresAt,
      fulfilledAt,
      purchasedPlan: "pro",
    })

    expect(highAfterPro).toEqual(highFirst)
    expect(proAfterHigh).toEqual(highFirst)
  })
})

describe("token-ledger conflict policy", () => {
  const exactDuplicate = {
    ledgerBillingOrderId: "order-1",
    ledgerExternalReference: "payment-1",
    orderId: "order-1",
    paymentId: "payment-1",
  }

  it("accepts only the same ledger payment and paid order as a duplicate", () => {
    expect(isExactLedgerDuplicate(exactDuplicate)).toBe(true)
  })

  it("treats a different payment or order as an incident", () => {
    expect(isExactLedgerDuplicate({ ...exactDuplicate, paymentId: "payment-2" })).toBe(false)
    expect(isExactLedgerDuplicate({ ...exactDuplicate, ledgerBillingOrderId: "order-2" })).toBe(false)
  })
})

describe("recurring payment policy", () => {
  it("allows the first matching payment for every product", () => {
    expect(classifyOrderPayment({ autoRenew: false, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "ready", paymentAutoRenew: false, productKind: "tokens" })).toBe("fulfill")
    expect(classifyOrderPayment({ autoRenew: true, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "ready", paymentAutoRenew: true, productKind: "plan" })).toBe("fulfill")
  })

  it("allows later payments only for an opted-in plan subscription", () => {
    expect(classifyOrderPayment({ autoRenew: true, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "paid", paymentAutoRenew: true, productKind: "plan" })).toBe("fulfill")
    expect(classifyOrderPayment({ autoRenew: false, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "paid", paymentAutoRenew: false, productKind: "plan" })).toBe("reject")
    expect(classifyOrderPayment({ autoRenew: true, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "paid", paymentAutoRenew: true, productKind: "tokens" })).toBe("reject")
  })

  it("rejects an auto-renew metadata mismatch", () => {
    expect(classifyOrderPayment({ autoRenew: true, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "ready", paymentAutoRenew: false, productKind: "plan" })).toBe("reject")
    expect(classifyOrderPayment({ autoRenew: false, existingPaymentOrderId: null, orderId: "order-1", orderStatus: "ready", paymentAutoRenew: true, productKind: "plan" })).toBe("reject")
  })

  it("deduplicates the same payment ID even when Whop uses a different event ID", () => {
    expect(classifyOrderPayment({ autoRenew: false, existingPaymentOrderId: "order-1", orderId: "order-1", orderStatus: "paid", paymentAutoRenew: false, productKind: "plan" })).toBe("duplicate")
    expect(classifyOrderPayment({ autoRenew: false, existingPaymentOrderId: "order-other", orderId: "order-1", orderStatus: "paid", paymentAutoRenew: false, productKind: "plan" })).toBe("reject")
  })
})
