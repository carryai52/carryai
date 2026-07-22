import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { billingOrder, billingWebhookEvent, tokenLedger, user } from "@/lib/db/schema"
import { classifyOrderPayment, isExactLedgerDuplicate, resolvePlanEntitlementAfterPurchase } from "./fulfillment-policy"
import { BILLING_PRODUCTS } from "./products"
import { isCryptoPaymentMethodType, parsePaymentSucceeded } from "./webhook"
import { rewardFirstPlanReferralPurchase } from "@/lib/referrals"

export class InvalidSignedWebhookError extends Error {}
export class RetryableWebhookError extends Error {}

export interface WebhookProcessingResult {
  duplicate?: boolean
  status: "completed" | "ignored" | "rejected"
}

function genericEvent(event: unknown): { id: string; type: string; payload: Record<string, unknown> } {
  if (!event || typeof event !== "object") throw new InvalidSignedWebhookError("invalid_webhook_event")
  const payload = event as Record<string, unknown>
  if (typeof payload.id !== "string" || !payload.id || typeof payload.type !== "string" || !payload.type) {
    throw new InvalidSignedWebhookError("invalid_webhook_event")
  }
  return { id: payload.id, type: payload.type, payload }
}

export async function processVerifiedWebhook(event: unknown): Promise<WebhookProcessingResult> {
  const envelope = genericEvent(event)

  if (envelope.type !== "payment.succeeded") {
    return db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(billingWebhookEvent)
        .values({
          id: envelope.id,
          eventType: envelope.type,
          payload: envelope.payload,
          status: "ignored",
          processedAt: new Date(),
        })
        .onConflictDoNothing({ target: billingWebhookEvent.id })
        .returning({ id: billingWebhookEvent.id })
      return { status: "ignored", duplicate: !inserted }
    })
  }

  let payment
  try {
    payment = parsePaymentSucceeded(event)
  } catch (error) {
    await db
      .insert(billingWebhookEvent)
      .values({
        id: envelope.id,
        eventType: envelope.type,
        payload: envelope.payload,
        status: "rejected",
        error: error instanceof Error ? error.message.slice(0, 500) : "invalid_payment_event",
        processedAt: new Date(),
      })
      .onConflictDoNothing({ target: billingWebhookEvent.id })
    throw new InvalidSignedWebhookError("invalid_payment_event")
  }

  return db.transaction(async (tx) => {
    const [eventRow] = await tx
      .insert(billingWebhookEvent)
      .values({
        id: payment.eventId,
        eventType: envelope.type,
        whopPaymentId: payment.paymentId,
        payload: envelope.payload,
        status: "processing",
      })
      .onConflictDoNothing({ target: billingWebhookEvent.id })
      .returning({ id: billingWebhookEvent.id })

    if (!eventRow) return { status: "completed", duplicate: true }

    // Serialize every payment for an order. Whop does not guarantee webhook
    // ordering, and a one-time checkout must never fulfill two different
    // payments that arrived concurrently.
    const [order] = await tx.select().from(billingOrder).where(eq(billingOrder.id, payment.orderId)).for("update")
    if (!order) {
      await tx
        .update(billingWebhookEvent)
        .set({ status: "rejected", error: "billing_order_missing", processedAt: new Date() })
        .where(eq(billingWebhookEvent.id, payment.eventId))
      return { status: "rejected" }
    }
    if (order.status === "creating") throw new RetryableWebhookError("billing_order_not_ready")

    await tx
      .update(billingWebhookEvent)
      .set({ billingOrderId: order.id })
      .where(eq(billingWebhookEvent.id, payment.eventId))

    const product = BILLING_PRODUCTS[payment.productId]
    const [existingPaymentGrant] = await tx
      .select({ billingOrderId: tokenLedger.billingOrderId })
      .from(tokenLedger)
      .where(eq(tokenLedger.externalReference, payment.paymentId))
      .limit(1)
    const disposition = classifyOrderPayment({
      autoRenew: order.autoRenew,
      existingPaymentOrderId: existingPaymentGrant?.billingOrderId ?? null,
      orderId: order.id,
      orderStatus: order.status,
      paymentAutoRenew: payment.autoRenew,
      productKind: product.kind,
    })
    if (disposition !== "fulfill") {
      const duplicate = disposition === "duplicate"
      await tx
        .update(billingWebhookEvent)
        .set({
          status: duplicate ? "completed" : "rejected",
          error: duplicate ? null : existingPaymentGrant ? "payment_already_fulfilled_for_different_order" : "payment_order_mismatch",
          processedAt: new Date(),
        })
        .where(eq(billingWebhookEvent.id, payment.eventId))
      return { status: duplicate ? "completed" : "rejected", duplicate: duplicate || undefined }
    }

    const mismatch =
      order.userId !== payment.userId ||
      order.productId !== payment.productId ||
      order.checkoutMode !== payment.checkoutMode ||
      order.currency !== payment.currency ||
      order.amount !== payment.amount ||
      (order.checkoutMode === "crypto" && !isCryptoPaymentMethodType(payment.paymentMethodType)) ||
      (order.autoRenew && isCryptoPaymentMethodType(payment.paymentMethodType)) ||
      order.whopCheckoutConfigurationId !== payment.checkoutConfigurationId ||
      order.whopPlanId !== payment.whopPlanId ||
      product.whopProductId !== payment.whopProductId

    if (mismatch) {
      await tx
        .update(billingWebhookEvent)
        .set({ status: "rejected", error: "payment_order_mismatch", processedAt: new Date() })
        .where(eq(billingWebhookEvent.id, payment.eventId))
      return { status: "rejected" }
    }

    // Lock the buyer before inserting the ledger row. Besides making the plan
    // policy below race-safe, this avoids two same-user fulfillments both
    // acquiring FK key-share locks and then deadlocking while upgrading to a
    // user-row update lock.
    const [lockedUser] = await tx
      .select({ plan: user.plan, planExpiresAt: user.planExpiresAt, tokens: user.tokens })
      .from(user)
      .where(eq(user.id, order.userId))
      .for("update")
    if (!lockedUser) throw new RetryableWebhookError("billing_user_missing")

    const ledgerId = crypto.randomUUID()
    const [claimed] = await tx
      .insert(tokenLedger)
      .values({
        id: ledgerId,
        userId: order.userId,
        billingOrderId: order.id,
        delta: product.tokenGrant,
        balanceAfter: 0,
        reason: `purchase:${payment.productId}`,
        externalReference: payment.paymentId,
      })
      .onConflictDoNothing()
      .returning({ id: tokenLedger.id })

    if (!claimed) {
      // A unique conflict can be either a legitimate retry or evidence that a
      // different payment/order tried to claim an existing grant. Re-read both
      // records after PostgreSQL has resolved any concurrent insert; never
      // classify a conflict as duplicate from the constraint alone.
      const [conflictingLedger] = await tx
        .select({ billingOrderId: tokenLedger.billingOrderId, externalReference: tokenLedger.externalReference })
        .from(tokenLedger)
        .where(eq(tokenLedger.externalReference, payment.paymentId))
        .limit(1)
      const duplicate = isExactLedgerDuplicate({
        ledgerBillingOrderId: conflictingLedger?.billingOrderId ?? null,
        ledgerExternalReference: conflictingLedger?.externalReference ?? null,
        orderId: order.id,
        paymentId: payment.paymentId,
      })

      await tx
        .update(billingWebhookEvent)
        .set({
          status: duplicate ? "completed" : "rejected",
          error: duplicate ? null : "token_ledger_conflict_payment_or_order_mismatch",
          processedAt: new Date(),
        })
        .where(eq(billingWebhookEvent.id, payment.eventId))
      return duplicate ? { status: "completed", duplicate: true } : { status: "rejected" }
    }

    const fulfilledAt = new Date()
    const entitlement =
      product.kind === "plan"
        ? resolvePlanEntitlementAfterPurchase({
            accessDays: product.accessDays,
            currentPlan: lockedUser.plan,
            currentPlanExpiresAt: lockedUser.planExpiresAt,
            fulfilledAt,
            purchasedPlan: product.plan,
          })
        : null
    const [updatedUser] = await tx
      .update(user)
      .set({
        tokens: lockedUser.tokens + product.tokenGrant,
        updatedAt: fulfilledAt,
        ...(entitlement
          ? {
              plan: entitlement.plan,
              planExpiresAt: entitlement.planExpiresAt,
            }
          : {}),
      })
      .where(eq(user.id, order.userId))
      .returning({ tokens: user.tokens })

    if (!updatedUser) throw new RetryableWebhookError("billing_user_missing")

    await tx.update(tokenLedger).set({ balanceAfter: updatedUser.tokens }).where(eq(tokenLedger.id, ledgerId))
    if (product.kind === "plan") {
      await rewardFirstPlanReferralPurchase(tx, {
        billingOrderId: order.id,
        buyerUserId: order.userId,
        now: fulfilledAt,
        productId: payment.productId,
      })
    }
    await tx
      .update(billingOrder)
      .set({
        status: "paid",
        whopPaymentId: payment.paymentId,
        paidAt: order.paidAt ?? fulfilledAt,
        lastPaymentAt: fulfilledAt,
        updatedAt: fulfilledAt,
        lastError: null,
      })
      .where(eq(billingOrder.id, order.id))
    await tx
      .update(billingWebhookEvent)
      .set({ status: "completed", processedAt: fulfilledAt })
      .where(eq(billingWebhookEvent.id, payment.eventId))

    return { status: "completed" }
  })
}
