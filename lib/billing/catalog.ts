import type { TranslationKey } from "@/lib/i18n"
import { BILLING_PRODUCTS } from "./products"

export type PlanId = "free" | "pro" | "high"

export interface PlanDefinition {
  id: PlanId
  nameKey: TranslationKey
  pricingDescriptionKey: TranslationKey
  welcomeDescriptionKey: TranslationKey
  tokenGrant: number
  highlighted?: boolean
  purchasable: boolean
}

export const PLAN_CATALOG: readonly PlanDefinition[] = [
  {
    id: "free",
    nameKey: "free",
    pricingDescriptionKey: "freeDesc",
    welcomeDescriptionKey: "welcomePlanFreeDesc",
    tokenGrant: 5,
    purchasable: false,
  },
  {
    id: "pro",
    nameKey: "pro",
    pricingDescriptionKey: "proDesc",
    welcomeDescriptionKey: "welcomePlanProDesc",
    tokenGrant: BILLING_PRODUCTS["plan-pro"].tokenGrant,
    highlighted: true,
    purchasable: true,
  },
  {
    id: "high",
    nameKey: "high",
    pricingDescriptionKey: "highDesc",
    welcomeDescriptionKey: "welcomePlanHighDesc",
    tokenGrant: BILLING_PRODUCTS["plan-high"].tokenGrant,
    purchasable: true,
  },
]

export function formatPlanTokenAllowance(
  plan: PlanDefinition,
  translate: (key: TranslationKey) => string,
): string {
  if (plan.id === "free") return translate("welcomePlanFreeTokens")
  return translate("planTokenAllowance").replace("{tokens}", String(plan.tokenGrant))
}

export const TOKEN_PACKS = [
  { id: "tokens-10", amountKey: "tokens10" as TranslationKey },
  { id: "tokens-50", amountKey: "tokens50" as TranslationKey },
  { id: "tokens-100", amountKey: "tokens100" as TranslationKey },
] as const

export type Currency = "USD" | "EUR" | "GBP" | "KZT" | "RUB" | "BRL" | "TRY" | "CAD" | "MXN" | "JPY" | "AUD" | "CHF" | "INR" | "PLN" | "SGD"
export type CatalogProductId = `plan-${PlanId}` | (typeof TOKEN_PACKS)[number]["id"]

export const CATALOG_PRICES: Record<Currency, Record<CatalogProductId, number>> = {
  USD: { "plan-free": 0, "plan-pro": 19.99, "plan-high": 49.99, "tokens-10": 9.99, "tokens-50": 49.99, "tokens-100": 89.99 },
  EUR: { "plan-free": 0, "plan-pro": 18.99, "plan-high": 46.99, "tokens-10": 8.99, "tokens-50": 46.99, "tokens-100": 84.99 },
  GBP: { "plan-free": 0, "plan-pro": 16.99, "plan-high": 39.99, "tokens-10": 7.99, "tokens-50": 39.99, "tokens-100": 74.99 },
  KZT: { "plan-free": 0, "plan-pro": 9_990, "plan-high": 24_990, "tokens-10": 4_990, "tokens-50": 19_990, "tokens-100": 37_990 },
  RUB: { "plan-free": 0, "plan-pro": 1_990, "plan-high": 4_990, "tokens-10": 990, "tokens-50": 4_990, "tokens-100": 8_990 },
  BRL: { "plan-free": 0, "plan-pro": 99.9, "plan-high": 249.9, "tokens-10": 49.9, "tokens-50": 249.9, "tokens-100": 449.9 },
  TRY: { "plan-free": 0, "plan-pro": 799, "plan-high": 1_999, "tokens-10": 399, "tokens-50": 1_999, "tokens-100": 3_599 },
  CAD: { "plan-free": 0, "plan-pro": 27.99, "plan-high": 68.99, "tokens-10": 13.99, "tokens-50": 68.99, "tokens-100": 124.99 },
  MXN: { "plan-free": 0, "plan-pro": 399, "plan-high": 999, "tokens-10": 199, "tokens-50": 999, "tokens-100": 1_799 },
  JPY: { "plan-free": 0, "plan-pro": 2_990, "plan-high": 7_490, "tokens-10": 1_490, "tokens-50": 7_490, "tokens-100": 13_490 },
  AUD: { "plan-free": 0, "plan-pro": 29.99, "plan-high": 74.99, "tokens-10": 14.99, "tokens-50": 74.99, "tokens-100": 134.99 },
  CHF: { "plan-free": 0, "plan-pro": 17.99, "plan-high": 44.99, "tokens-10": 8.99, "tokens-50": 44.99, "tokens-100": 79.99 },
  INR: { "plan-free": 0, "plan-pro": 1_699, "plan-high": 4_249, "tokens-10": 849, "tokens-50": 4_249, "tokens-100": 7_649 },
  PLN: { "plan-free": 0, "plan-pro": 79.99, "plan-high": 199.99, "tokens-10": 39.99, "tokens-50": 199.99, "tokens-100": 359.99 },
  SGD: { "plan-free": 0, "plan-pro": 25.99, "plan-high": 64.99, "tokens-10": 12.99, "tokens-50": 64.99, "tokens-100": 116.99 },
}

export function canPurchasePlan(plan: PlanDefinition, currentPlan: string): boolean {
  return plan.purchasable && currentPlan === "free"
}
