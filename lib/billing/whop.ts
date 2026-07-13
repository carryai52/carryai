import Whop from "@whop/sdk"
import type { Currency } from "./catalog"
import { BILLING_PRODUCTS, type CheckoutMode, type PaidProductId } from "./products"

export const WHOP_METADATA_KEYS = {
  orderId: "billing_order_id",
  userId: "aicarry_user_id",
  productId: "aicarry_product_id",
  checkoutMode: "aicarry_checkout_mode",
} as const

export function buildWhopRequestOptions(orderId: string): Whop.RequestOptions {
  return {
    idempotencyKey: orderId,
    // @whop/sdk 0.0.40 does not attach idempotencyKey unless its client-level
    // idempotencyHeader is configured, so send Whop's standard header explicitly.
    headers: { "Idempotency-Key": orderId },
  }
}

interface BuildWhopCheckoutParamsInput {
  amount: number
  appBaseUrl: string
  companyId: string
  checkoutMode?: CheckoutMode
  cryptoEnabled?: boolean
  currency: Currency
  orderId: string
  productId: PaidProductId
  userId: string
}

export function buildWhopCheckoutParams({
  amount,
  appBaseUrl,
  companyId,
  checkoutMode = "local",
  cryptoEnabled = false,
  currency,
  orderId,
  productId,
  userId,
}: BuildWhopCheckoutParamsInput): Whop.CheckoutConfigurationCreateParams & {
  plan: Whop.CheckoutConfigurationCreateParams.CreateCheckoutSessionInputModePaymentWithPlan.Plan
} {
  if (checkoutMode === "crypto" && !cryptoEnabled) throw new Error("Whop crypto checkout is not enabled")
  const product = BILLING_PRODUCTS[productId]
  const whopCurrency = currency.toLowerCase() as Whop.Currency
  const baseUrl = appBaseUrl.replace(/\/$/, "")

  return {
    mode: "payment",
    currency: whopCurrency,
    allow_promo_codes: false,
    source_url: baseUrl,
    redirect_url: `${baseUrl}/billing/complete?orderId=${encodeURIComponent(orderId)}`,
    metadata: {
      [WHOP_METADATA_KEYS.orderId]: orderId,
      [WHOP_METADATA_KEYS.userId]: userId,
      [WHOP_METADATA_KEYS.productId]: productId,
      [WHOP_METADATA_KEYS.checkoutMode]: checkoutMode,
    },
    plan: {
      company_id: companyId,
      currency: whopCurrency,
      adaptive_pricing_enabled: false,
      initial_price: amount,
      plan_type: "one_time",
      release_method: "buy_now",
      override_tax_type: "inclusive",
      title: product.title,
      description: product.description,
      visibility: "hidden",
      // Checkout configurations are reusable. A unique, one-unit plan makes
      // each generated purchase URL single-use at Whop's own payment boundary.
      force_create_new_plan: true,
      stock: 1,
      ...(product.accessDays ? { expiration_days: product.accessDays } : {}),
      payment_method_configuration: {
        include_platform_defaults: checkoutMode === "local",
        enabled: cryptoEnabled && (checkoutMode === "crypto" || whopCurrency === "usd") ? ["crypto"] : [],
        disabled: [],
      },
      product_id: product.whopProductId,
    },
  }
}

let client: Whop | null = null

export function getWhopClient(): Whop {
  if (client) return client

  const apiKey = process.env.WHOP_API_KEY
  const webhookKey = process.env.WHOP_WEBHOOK_SECRET
  if (!apiKey) throw new Error("WHOP_API_KEY is not configured")

  client = new Whop({
    apiKey,
    webhookKey: webhookKey || null,
    appID: process.env.WHOP_APP_ID || null,
  })
  return client
}
