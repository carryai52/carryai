import Whop from "@whop/sdk"
import type { Lang } from "@/lib/preferences"
import type { Currency } from "./catalog"
import { CURRENT_WHOP_CHECKOUT_POLICY_VERSION, isCurrentWhopCheckoutPolicy } from "./checkout-policy"
import { BILLING_PRODUCTS, getCheckoutProductCopy, type CheckoutMode, type PaidProductId } from "./products"

export const WHOP_METADATA_KEYS = {
  orderId: "billing_order_id",
  userId: "aicarry_user_id",
  productId: "aicarry_product_id",
  checkoutMode: "aicarry_checkout_mode",
  autoRenew: "aicarry_auto_renew",
  locale: "aicarry_locale",
  checkoutPolicyVersion: "aicarry_checkout_policy_version",
} as const

const WHOP_BRAND_LOGO_FILE_ID = "file_vYNBmcZlrqR7V"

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
  autoRenew?: boolean
  companyId: string
  checkoutMode?: CheckoutMode
  checkoutPolicyVersion?: number
  currency: Currency
  locale?: Lang
  orderId: string
  productId: PaidProductId
  userId: string
}

export function buildWhopCheckoutParams({
  amount,
  appBaseUrl,
  autoRenew = false,
  companyId,
  checkoutMode = "local",
  checkoutPolicyVersion = CURRENT_WHOP_CHECKOUT_POLICY_VERSION,
  currency,
  locale = "en",
  orderId,
  productId,
  userId,
}: BuildWhopCheckoutParamsInput): Whop.CheckoutConfigurationCreateParams & {
  plan: Whop.CheckoutConfigurationCreateParams.CreateCheckoutSessionInputModePaymentWithPlan.Plan
} {
  if (checkoutMode === "crypto") throw new Error("Whop crypto checkout is disabled")
  if (!isCurrentWhopCheckoutPolicy(checkoutPolicyVersion)) throw new Error("Whop checkout policy is outdated")
  const product = BILLING_PRODUCTS[productId]
  const productCopy = getCheckoutProductCopy(productId, locale)
  if (autoRenew && product.kind !== "plan") throw new Error("Only plan purchases can renew")
  const whopCurrency = currency.toLowerCase() as Whop.Currency
  const baseUrl = appBaseUrl.replace(/\/$/, "")

  return {
    mode: "payment",
    currency: whopCurrency,
    allow_promo_codes: false,
    checkout_styling: {
      background_color: "#f7f7f5",
      border_style: "rounded",
      button_color: "#0a0a0a",
      font_family: "system",
    },
    source_url: baseUrl,
    redirect_url: `${baseUrl}/billing/complete?orderId=${encodeURIComponent(orderId)}`,
    metadata: {
      [WHOP_METADATA_KEYS.orderId]: orderId,
      [WHOP_METADATA_KEYS.userId]: userId,
      [WHOP_METADATA_KEYS.productId]: productId,
      [WHOP_METADATA_KEYS.checkoutMode]: checkoutMode,
      [WHOP_METADATA_KEYS.autoRenew]: autoRenew ? "true" : "false",
      [WHOP_METADATA_KEYS.locale]: locale,
      [WHOP_METADATA_KEYS.checkoutPolicyVersion]: String(checkoutPolicyVersion),
    },
    plan: {
      company_id: companyId,
      currency: whopCurrency,
      adaptive_pricing_enabled: false,
      initial_price: autoRenew ? 0 : amount,
      plan_type: autoRenew ? "renewal" : "one_time",
      release_method: "buy_now",
      override_tax_type: "inclusive",
      title: productCopy.title,
      description: productCopy.description,
      visibility: "hidden",
      // Checkout configurations are reusable. A unique, one-unit plan makes
      // each generated purchase URL single-use at Whop's own payment boundary.
      force_create_new_plan: true,
      image: { id: WHOP_BRAND_LOGO_FILE_ID },
      stock: 1,
      ...(autoRenew
        ? { billing_period: product.accessDays, renewal_price: amount }
        : product.accessDays
          ? { expiration_days: product.accessDays }
          : {}),
      payment_method_configuration: {
        include_platform_defaults: true,
        enabled: [],
        // Platform defaults can include crypto even when we do not explicitly
        // enable it. Disable it on every new checkout until the product opts in.
        disabled: ["crypto"],
      },
      product_id: product.whopProductId,
    },
  }
}

interface ExpectedWhopCheckoutInput {
  amount: number
  autoRenew: boolean
  companyId: string
  currency: Currency
  productId: PaidProductId
}

interface ExistingWhopCheckoutInput extends ExpectedWhopCheckoutInput {
  checkoutMode: CheckoutMode
  checkoutPolicyVersion?: number
  locale: Lang
  orderId: string
  userId: string
}

/**
 * Verify the provider-created pricing terms before exposing its purchase URL.
 * In payment mode Whop documents and returns the checkout-level `currency` as
 * null; the nested plan currency is the authoritative charge currency.
 */
export function isExpectedWhopCheckout(checkout: unknown, expected: ExpectedWhopCheckoutInput): boolean {
  if (!checkout || typeof checkout !== "object") return false
  const record = checkout as Record<string, unknown>
  const plan = record.plan
  if (!plan || typeof plan !== "object") return false
  const providerPlan = plan as Record<string, unknown>
  const product = BILLING_PRODUCTS[expected.productId]
  const currency = expected.currency.toLowerCase()

  if (
    record.company_id !== expected.companyId ||
    record.mode !== "payment" ||
    typeof providerPlan.id !== "string" ||
    providerPlan.id.length === 0 ||
    providerPlan.currency !== currency
  ) {
    return false
  }

  if (expected.autoRenew) {
    return (
      product.kind === "plan" &&
      providerPlan.plan_type === "renewal" &&
      providerPlan.initial_price === 0 &&
      providerPlan.renewal_price === expected.amount &&
      providerPlan.billing_period === product.accessDays &&
      providerPlan.expiration_days === null
    )
  }

  return (
    providerPlan.plan_type === "one_time" &&
    providerPlan.initial_price === expected.amount &&
    providerPlan.renewal_price === 0 &&
    providerPlan.billing_period === null &&
    providerPlan.expiration_days === product.accessDays
  )
}

export function selectExistingWhopCheckout<T>(
  checkouts: readonly T[],
  expected: ExistingWhopCheckoutInput,
): T | null {
  const checkoutPolicyVersion = expected.checkoutPolicyVersion ?? CURRENT_WHOP_CHECKOUT_POLICY_VERSION
  if (!isCurrentWhopCheckoutPolicy(checkoutPolicyVersion)) return null

  for (const checkout of checkouts) {
    if (!checkout || typeof checkout !== "object") continue
    const metadata = (checkout as Record<string, unknown>).metadata
    if (!metadata || typeof metadata !== "object") continue
    const values = metadata as Record<string, unknown>
    const metadataAutoRenew = values[WHOP_METADATA_KEYS.autoRenew]
    const autoRenewMatches = expected.autoRenew
      ? metadataAutoRenew === true || metadataAutoRenew === "true"
      : metadataAutoRenew === false || metadataAutoRenew === "false" || metadataAutoRenew === undefined
    const metadataLocale = values[WHOP_METADATA_KEYS.locale]
    const localeMatches = metadataLocale === expected.locale || (expected.locale === "en" && metadataLocale === undefined)

    if (
      values[WHOP_METADATA_KEYS.orderId] === expected.orderId &&
      values[WHOP_METADATA_KEYS.userId] === expected.userId &&
      values[WHOP_METADATA_KEYS.productId] === expected.productId &&
      values[WHOP_METADATA_KEYS.checkoutMode] === expected.checkoutMode &&
      values[WHOP_METADATA_KEYS.checkoutPolicyVersion] === String(checkoutPolicyVersion) &&
      autoRenewMatches &&
      localeMatches &&
      isExpectedWhopCheckout(checkout, expected)
    ) {
      return checkout
    }
  }
  return null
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
