import { describe, expect, it } from "vitest"
import { isExactLedgerDuplicate, resolvePlanEntitlementAfterPurchase } from "./fulfillment-policy"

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
    orderStatus: "paid",
    orderWhopPaymentId: "payment-1",
    paymentId: "payment-1",
  }

  it("accepts only the same ledger payment and paid order as a duplicate", () => {
    expect(isExactLedgerDuplicate(exactDuplicate)).toBe(true)
  })

  it("treats a different payment or order as an incident", () => {
    expect(isExactLedgerDuplicate({ ...exactDuplicate, paymentId: "payment-2" })).toBe(false)
    expect(isExactLedgerDuplicate({ ...exactDuplicate, ledgerBillingOrderId: "order-2" })).toBe(false)
    expect(isExactLedgerDuplicate({ ...exactDuplicate, orderStatus: "ready" })).toBe(false)
  })
})
