import { isActivePaidPlan } from "./entitlement-policy"

const DAY_MS = 24 * 60 * 60 * 1000

export function resolvePlanEntitlementAfterPurchase(input: {
  accessDays: number
  currentPlan: string
  currentPlanExpiresAt: Date | null
  fulfilledAt: Date
  purchasedPlan: "pro" | "high"
}): { plan: "pro" | "high"; planExpiresAt: Date | null } {
  const { accessDays, currentPlan, currentPlanExpiresAt, fulfilledAt, purchasedPlan } = input
  const purchasedExpiry = new Date(fulfilledAt.getTime() + accessDays * DAY_MS)

  // A Pro checkout may have been created before the buyer upgraded to High.
  // It still grants its tokens, but it must not turn a cheaper Pro payment into
  // an extension of the active High entitlement.
  if (purchasedPlan === "pro" && currentPlan === "high" && isActivePaidPlan(currentPlan, currentPlanExpiresAt, fulfilledAt)) {
    return { plan: "high", planExpiresAt: currentPlanExpiresAt }
  }

  // Likewise, an active cheaper Pro term must not be converted into extra
  // High days. Starting High from fulfillment time makes simultaneous Pro +
  // High payments converge on the same High entitlement regardless of webhook
  // arrival order; the Pro purchase still grants its advertised tokens.
  if (purchasedPlan === "high" && currentPlan === "pro" && isActivePaidPlan(currentPlan, currentPlanExpiresAt, fulfilledAt)) {
    return { plan: "high", planExpiresAt: purchasedExpiry }
  }

  const termStart = Math.max(currentPlanExpiresAt?.getTime() ?? fulfilledAt.getTime(), fulfilledAt.getTime())
  return {
    plan: purchasedPlan,
    planExpiresAt: new Date(termStart + accessDays * DAY_MS),
  }
}

export function isExactLedgerDuplicate(input: {
  ledgerBillingOrderId: string | null
  ledgerExternalReference: string | null
  orderId: string
  paymentId: string
}): boolean {
  return (
    input.ledgerBillingOrderId === input.orderId &&
    input.ledgerExternalReference === input.paymentId
  )
}

export function classifyOrderPayment(input: {
  autoRenew: boolean
  existingPaymentOrderId: string | null
  orderId: string
  orderStatus: string
  paymentAutoRenew: boolean
  productKind: "plan" | "tokens"
}): "duplicate" | "fulfill" | "reject" {
  if (input.existingPaymentOrderId !== null) {
    return input.existingPaymentOrderId === input.orderId ? "duplicate" : "reject"
  }
  if (input.paymentAutoRenew !== input.autoRenew) return "reject"
  if (input.orderStatus === "ready") return "fulfill"
  return input.orderStatus === "paid" && input.autoRenew && input.productKind === "plan" ? "fulfill" : "reject"
}
