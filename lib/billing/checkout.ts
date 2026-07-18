import { and, count, desc, eq, inArray, lt } from "drizzle-orm"
import { db } from "@/lib/db"
import { billingOrder, user } from "@/lib/db/schema"
import { shouldBlockPlanReplacement } from "./entitlement-policy"
import { getChargeAmount, parseAcceptLanguage, resolveCurrency } from "./pricing"
import { BILLING_PRODUCTS, type CheckoutMode, type PaidProductId } from "./products"
import { CURRENT_WHOP_CHECKOUT_POLICY_VERSION, isCurrentWhopCheckoutPolicy } from "./checkout-policy"
import { buildWhopCheckoutParams, buildWhopRequestOptions, getWhopClient, selectExistingWhopCheckout } from "./whop"
import { normalizedPurchaseUrl } from "./checkout-url"
import type { Lang } from "@/lib/preferences"

const CHECKOUT_STALE_AFTER_MS = 5 * 60 * 1000
const MAX_ACTIVE_CHECKOUTS_PER_USER = 10

export class BillingCheckoutError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message = code,
  ) {
    super(message)
  }
}

export interface CheckoutResult {
  amount: number
  autoRenew: boolean
  checkoutMode: CheckoutMode
  currency: string
  orderId: string
  productId: PaidProductId
  purchaseUrl: string
  status: string
}

interface CreateCheckoutInput {
  appBaseUrl: string
  countryCode: string | null
  acceptLanguage: string | null
  autoRenew: boolean
  checkoutMode: CheckoutMode
  locale: Lang
  productId: PaidProductId
  requestId: string
  userId: string
}

function storedCheckoutResult(order: typeof billingOrder.$inferSelect): CheckoutResult {
  if (!order.purchaseUrl) throw new BillingCheckoutError("checkout_unavailable", 503)
  return {
    amount: order.amount,
    autoRenew: order.autoRenew,
    checkoutMode: order.checkoutMode as CheckoutMode,
    currency: order.currency,
    orderId: order.id,
    productId: order.productId as PaidProductId,
    purchaseUrl: order.purchaseUrl,
    status: order.status,
  }
}

async function claimExistingOrder(order: typeof billingOrder.$inferSelect): Promise<typeof billingOrder.$inferSelect> {
  if (order.status === "ready" || order.status === "paid") return order

  const now = new Date()
  const staleBefore = new Date(now.getTime() - CHECKOUT_STALE_AFTER_MS)
  const canRetry = order.status === "failed"
  const condition = canRetry
    ? and(eq(billingOrder.id, order.id), eq(billingOrder.status, "failed"))
    : and(eq(billingOrder.id, order.id), eq(billingOrder.status, "creating"), lt(billingOrder.updatedAt, staleBefore))

  const [claimed] = await db
    .update(billingOrder)
    .set({ status: "creating", lastError: null, updatedAt: now })
    .where(condition)
    .returning()

  if (!claimed) throw new BillingCheckoutError("checkout_in_progress", 409)
  return claimed
}

function assertCurrentCheckoutPolicy(order: typeof billingOrder.$inferSelect) {
  // Paid historical orders remain fulfillable and auditable. An unpaid legacy
  // URL, however, must never be exposed again after payment policy changes.
  if (order.status !== "paid" && !isCurrentWhopCheckoutPolicy(order.checkoutPolicyVersion)) {
    throw new BillingCheckoutError("checkout_policy_outdated", 409)
  }
}

export async function createCheckout(input: CreateCheckoutInput): Promise<CheckoutResult> {
  const requestedProduct = BILLING_PRODUCTS[input.productId]
  if (input.autoRenew && requestedProduct.kind !== "plan") {
    throw new BillingCheckoutError("auto_renew_not_available", 400)
  }
  if (input.checkoutMode === "crypto") {
    throw new BillingCheckoutError("crypto_checkout_disabled", 400)
  }
  const currency = resolveCurrency(input.countryCode, parseAcceptLanguage(input.acceptLanguage))
  const amount = getChargeAmount(input.productId, currency)
  const [existingRequest] = await db
    .select()
    .from(billingOrder)
    .where(and(eq(billingOrder.userId, input.userId), eq(billingOrder.requestId, input.requestId)))
    .limit(1)

  let order: typeof billingOrder.$inferSelect
  let reconcileProviderCheckout = false
  if (existingRequest) {
    if (
      existingRequest.productId !== input.productId ||
      existingRequest.checkoutMode !== input.checkoutMode ||
      existingRequest.locale !== input.locale ||
      existingRequest.autoRenew !== input.autoRenew
    ) {
      throw new BillingCheckoutError("request_id_reused", 409)
    }
    assertCurrentCheckoutPolicy(existingRequest)
    if (existingRequest.status === "ready" || existingRequest.status === "paid") {
      return storedCheckoutResult(existingRequest)
    }
    order = await claimExistingOrder(existingRequest)
    reconcileProviderCheckout = true
  } else {
    // Serialize checkout reservations per buyer. The user-row lock makes the
    // active-count check and insert one atomic admission decision even when
    // parallel requests use different request IDs. Whop is called only after
    // this short transaction commits.
    const reservation = await db.transaction(async (tx) => {
      const [buyer] = await tx
        .select({ plan: user.plan, planExpiresAt: user.planExpiresAt })
        .from(user)
        .where(eq(user.id, input.userId))
        .for("update")
      if (!buyer) throw new BillingCheckoutError("billing_user_missing", 404)

      // The first read happened before acquiring the lock, so repeat the
      // idempotency lookup after it. A concurrent request with the same ID has
      // necessarily committed before this point.
      const [concurrentRequest] = await tx
        .select()
        .from(billingOrder)
        .where(and(eq(billingOrder.userId, input.userId), eq(billingOrder.requestId, input.requestId)))
        .limit(1)
      if (concurrentRequest) return { kind: "existing" as const, order: concurrentRequest }

      const reservationNow = new Date()
      const product = BILLING_PRODUCTS[input.productId]
      if (product.kind === "plan" && shouldBlockPlanReplacement(buyer.plan, buyer.planExpiresAt, reservationNow)) {
        throw new BillingCheckoutError("active_plan_replacement_not_supported", 409)
      }

      // Reuse an unpaid single-use URL for the same purchase instead of
      // creating another provider resource every time the dialog is reopened.
      const [reusable] = await tx
        .select()
        .from(billingOrder)
        .where(
          and(
            eq(billingOrder.userId, input.userId),
            eq(billingOrder.productId, input.productId),
            eq(billingOrder.checkoutMode, input.checkoutMode),
            eq(billingOrder.locale, input.locale),
            eq(billingOrder.checkoutPolicyVersion, CURRENT_WHOP_CHECKOUT_POLICY_VERSION),
            eq(billingOrder.autoRenew, input.autoRenew),
            eq(billingOrder.currency, currency),
            eq(billingOrder.amount, amount),
            eq(billingOrder.status, "ready"),
          ),
        )
        .orderBy(desc(billingOrder.createdAt))
        .limit(1)
      if (reusable) return { kind: "reusable" as const, order: reusable }

      if (product.kind === "plan") {
        const [activePlanCheckout] = await tx
          .select({ id: billingOrder.id })
          .from(billingOrder)
          .where(
            and(
              eq(billingOrder.userId, input.userId),
              inArray(billingOrder.productId, ["plan-pro", "plan-high"]),
              eq(billingOrder.checkoutPolicyVersion, CURRENT_WHOP_CHECKOUT_POLICY_VERSION),
              inArray(billingOrder.status, ["creating", "ready"]),
            ),
          )
          .limit(1)
        if (activePlanCheckout) {
          throw new BillingCheckoutError("plan_checkout_already_active", 409)
        }
      }

      const [{ activeCount }] = await tx
        .select({ activeCount: count() })
        .from(billingOrder)
        .where(
          and(
            eq(billingOrder.userId, input.userId),
            eq(billingOrder.checkoutPolicyVersion, CURRENT_WHOP_CHECKOUT_POLICY_VERSION),
            inArray(billingOrder.status, ["creating", "ready"]),
          ),
        )
      if (activeCount >= MAX_ACTIVE_CHECKOUTS_PER_USER) {
        throw new BillingCheckoutError("too_many_active_checkouts", 429)
      }

      const [inserted] = await tx
        .insert(billingOrder)
        .values({
          id: crypto.randomUUID(),
          userId: input.userId,
          requestId: input.requestId,
          productId: input.productId,
          checkoutMode: input.checkoutMode,
          locale: input.locale,
          checkoutPolicyVersion: CURRENT_WHOP_CHECKOUT_POLICY_VERSION,
          autoRenew: input.autoRenew,
          currency,
          amount,
          status: "creating",
          updatedAt: reservationNow,
        })
        .onConflictDoNothing({ target: [billingOrder.userId, billingOrder.requestId] })
        .returning()

      if (inserted) return { kind: "created" as const, order: inserted }

      // Defensive fallback for legacy writers that may not take the user lock.
      const [concurrent] = await tx
        .select()
        .from(billingOrder)
        .where(and(eq(billingOrder.userId, input.userId), eq(billingOrder.requestId, input.requestId)))
        .limit(1)
      if (!concurrent) throw new BillingCheckoutError("checkout_order_missing", 503)
      return { kind: "existing" as const, order: concurrent }
    })

    if (reservation.kind === "reusable") return storedCheckoutResult(reservation.order)

    if (reservation.kind === "existing") {
      const concurrent = reservation.order
      if (
        concurrent.productId !== input.productId ||
        concurrent.checkoutMode !== input.checkoutMode ||
        concurrent.locale !== input.locale ||
        concurrent.autoRenew !== input.autoRenew
      ) {
        throw new BillingCheckoutError("request_id_reused", 409)
      }
      assertCurrentCheckoutPolicy(concurrent)
      if (concurrent.status === "ready" || concurrent.status === "paid") {
        return storedCheckoutResult(concurrent)
      }
      order = await claimExistingOrder(concurrent)
      reconcileProviderCheckout = true
    } else {
      order = reservation.order
    }
  }

  const companyId = process.env.WHOP_COMPANY_ID
  if (!companyId) {
    await db
      .update(billingOrder)
      .set({ status: "failed", lastError: "WHOP_COMPANY_ID is not configured", updatedAt: new Date() })
      .where(eq(billingOrder.id, order.id))
    throw new BillingCheckoutError("billing_not_configured", 503)
  }

  try {
    const whop = getWhopClient()
    const expectedCheckout = {
      amount: order.amount,
      autoRenew: order.autoRenew,
      checkoutMode: order.checkoutMode as CheckoutMode,
      checkoutPolicyVersion: order.checkoutPolicyVersion,
      companyId,
      currency: order.currency as typeof currency,
      locale: order.locale as Lang,
      orderId: order.id,
      productId: order.productId as PaidProductId,
      userId: order.userId,
    }
    const recoveredCheckout = reconcileProviderCheckout
      ? selectExistingWhopCheckout(
          (await whop.checkoutConfigurations.list({
            company_id: companyId,
            created_after: new Date(order.createdAt.getTime() - 60_000).toISOString(),
            direction: "desc",
            first: 50,
          })).data,
          expectedCheckout,
        )
      : null
    const checkout = recoveredCheckout ?? await whop.checkoutConfigurations.create(
      buildWhopCheckoutParams({
        amount: order.amount,
        appBaseUrl: input.appBaseUrl,
        autoRenew: order.autoRenew,
        companyId,
        checkoutMode: order.checkoutMode as CheckoutMode,
        checkoutPolicyVersion: order.checkoutPolicyVersion,
        currency: order.currency as typeof currency,
        locale: order.locale as Lang,
        orderId: order.id,
        productId: order.productId as PaidProductId,
        userId: order.userId,
      }),
      buildWhopRequestOptions(order.id),
    )

    const checkoutPlan = checkout.plan
    if (!checkoutPlan || !selectExistingWhopCheckout([checkout], expectedCheckout)) {
      throw new Error("Whop returned a checkout that does not match the local order")
    }

    const purchaseUrl = normalizedPurchaseUrl(checkout.purchase_url)
    const [ready] = await db
      .update(billingOrder)
      .set({
        status: "ready",
        whopCheckoutConfigurationId: checkout.id,
        whopPlanId: checkoutPlan.id,
        purchaseUrl,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(and(eq(billingOrder.id, order.id), eq(billingOrder.status, "creating")))
      .returning()

    if (!ready) throw new Error("Billing order left the creating state unexpectedly")
    return storedCheckoutResult(ready)
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "unknown_checkout_error"
    await db
      .update(billingOrder)
      .set({ status: "failed", lastError: message, updatedAt: new Date() })
      .where(and(eq(billingOrder.id, order.id), eq(billingOrder.status, "creating")))
      .catch(() => {})

    if (error instanceof BillingCheckoutError) throw error
    throw new BillingCheckoutError("checkout_provider_error", 502, message)
  }
}

export function getAppBaseUrl(requestUrl: string): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL.replace(/\/$/, "")
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return new URL(requestUrl).origin
}
