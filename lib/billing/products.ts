export const PAID_PRODUCT_IDS = [
  "plan-pro",
  "plan-high",
  "tokens-10",
  "tokens-50",
  "tokens-100",
] as const

export type PaidProductId = (typeof PAID_PRODUCT_IDS)[number]

export const CHECKOUT_MODES = ["local", "crypto"] as const
export type CheckoutMode = (typeof CHECKOUT_MODES)[number]

export type BillingProduct =
  | {
      id: "plan-pro" | "plan-high"
      kind: "plan"
      plan: "pro" | "high"
      tokenGrant: number
      accessDays: 30
      whopProductId: string
      title: string
      description: string
    }
  | {
      id: "tokens-10" | "tokens-50" | "tokens-100"
      kind: "tokens"
      plan: null
      tokenGrant: number
      accessDays: null
      whopProductId: string
      title: string
      description: string
    }

export const BILLING_PRODUCTS: Record<PaidProductId, BillingProduct> = {
  "plan-pro": {
    id: "plan-pro",
    kind: "plan",
    plan: "pro",
    tokenGrant: 50,
    accessDays: 30,
    whopProductId: "prod_Vwg4bhar7Mwjl",
    title: "aicarry Pro — 30 days",
    description: "30 days of Pro access with 50 analysis tokens.",
  },
  "plan-high": {
    id: "plan-high",
    kind: "plan",
    plan: "high",
    tokenGrant: 100,
    accessDays: 30,
    whopProductId: "prod_NsStFm9HFWhCI",
    title: "aicarry High — 30 days",
    description: "30 days of High access with 100 analysis tokens.",
  },
  "tokens-10": {
    id: "tokens-10",
    kind: "tokens",
    plan: null,
    tokenGrant: 10,
    accessDays: null,
    whopProductId: "prod_c6h5h5hlw6Uiv",
    title: "10 aicarry tokens",
    description: "10 analysis tokens added to your aicarry balance.",
  },
  "tokens-50": {
    id: "tokens-50",
    kind: "tokens",
    plan: null,
    tokenGrant: 50,
    accessDays: null,
    whopProductId: "prod_QgfGik1mZ2MJ3",
    title: "50 aicarry tokens",
    description: "50 analysis tokens added to your aicarry balance.",
  },
  "tokens-100": {
    id: "tokens-100",
    kind: "tokens",
    plan: null,
    tokenGrant: 100,
    accessDays: null,
    whopProductId: "prod_60ppBW7haqZFz",
    title: "100 aicarry tokens",
    description: "100 analysis tokens added to your aicarry balance.",
  },
}

const paidProductIds = new Set<string>(PAID_PRODUCT_IDS)
const checkoutModes = new Set<string>(CHECKOUT_MODES)

export function isPaidProductId(value: unknown): value is PaidProductId {
  return typeof value === "string" && paidProductIds.has(value)
}

export function isCheckoutMode(value: unknown): value is CheckoutMode {
  return typeof value === "string" && checkoutModes.has(value)
}
