import type Whop from "@whop/sdk"
import type { Currency } from "./catalog"
import { isCheckoutMode, isPaidProductId, type CheckoutMode, type PaidProductId } from "./products"
import { WHOP_METADATA_KEYS } from "./whop"

type Unwrap = (body: string, options: { headers: Record<string, string> }) => unknown

export function verifyWhopWebhook(body: string, headers: Record<string, string>, unwrap: Unwrap): unknown {
  return unwrap(body, { headers })
}

export interface PaymentSucceededCoordinates {
  amount: number
  autoRenew: boolean
  checkoutConfigurationId: string
  checkoutMode: CheckoutMode
  currency: Currency
  eventId: string
  orderId: string
  paymentMethodType: string | null
  paymentId: string
  productId: PaidProductId
  userId: string
  whopPlanId: string
  whopProductId: string
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0
}

const CRYPTO_PAYMENT_METHOD_TYPES = new Set(["crypto", "coinbase", "coinflow"])

export function isCryptoPaymentMethodType(value: string | null): boolean {
  return value !== null && CRYPTO_PAYMENT_METHOD_TYPES.has(value)
}

export function parsePaymentSucceeded(event: unknown): PaymentSucceededCoordinates {
  if (!event || typeof event !== "object") throw new Error("invalid_payment_event")
  const record = event as Record<string, unknown>
  const data = record.data
  if (record.type !== "payment.succeeded" || !nonEmptyString(record.id) || !data || typeof data !== "object") {
    throw new Error("invalid_payment_event")
  }

  const payment = data as Record<string, unknown>
  const metadata = payment.metadata
  const plan = payment.plan
  const product = payment.product
  if (
    !metadata ||
    typeof metadata !== "object" ||
    !plan ||
    typeof plan !== "object" ||
    !product ||
    typeof product !== "object"
  ) {
    throw new Error("invalid_payment_event")
  }

  const paymentMetadata = metadata as Record<string, unknown>
  const paymentPlan = plan as Record<string, unknown>
  const paymentProduct = product as Record<string, unknown>
  const orderId = paymentMetadata[WHOP_METADATA_KEYS.orderId]
  const userId = paymentMetadata[WHOP_METADATA_KEYS.userId]
  const productId = paymentMetadata[WHOP_METADATA_KEYS.productId]
  const checkoutMode = paymentMetadata[WHOP_METADATA_KEYS.checkoutMode]
  const autoRenewMetadata = paymentMetadata[WHOP_METADATA_KEYS.autoRenew]
  const autoRenew = autoRenewMetadata === true || autoRenewMetadata === "true"
  const currency = typeof payment.currency === "string" ? payment.currency.toUpperCase() : null
  // `subtotal` excludes taxes. We create tax-inclusive plans, so Whop's
  // creator-facing `total` is the field that must match our configured price.
  const amount = payment.total

  if (
    payment.status !== "paid" ||
    !nonEmptyString(payment.id) ||
    !nonEmptyString(payment.checkout_configuration_id) ||
    !nonEmptyString(orderId) ||
    !nonEmptyString(userId) ||
    !isPaidProductId(productId) ||
    !isCheckoutMode(checkoutMode) ||
    !nonEmptyString(paymentPlan.id) ||
    !nonEmptyString(paymentProduct.id) ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    !nonEmptyString(currency)
  ) {
    throw new Error("invalid_payment_event")
  }

  return {
    amount,
    autoRenew,
    checkoutConfigurationId: payment.checkout_configuration_id,
    checkoutMode,
    currency: currency as Currency,
    eventId: record.id,
    orderId,
    paymentMethodType: typeof payment.payment_method_type === "string" ? payment.payment_method_type : null,
    paymentId: payment.id,
    productId,
    userId,
    whopPlanId: paymentPlan.id,
    whopProductId: paymentProduct.id,
  }
}

export type WhopWebhookEvent = Whop.UnwrapWebhookEvent
