import type { TranslationKey } from "@/lib/i18n"

export type PlanId = "free" | "pro" | "high"

export interface PlanDefinition {
  id: PlanId
  price: string
  nameKey: TranslationKey
  pricingDescriptionKey: TranslationKey
  welcomeDescriptionKey: TranslationKey
  welcomeTokensKey: TranslationKey
  highlighted?: boolean
  purchasable: boolean
}

export const PLAN_CATALOG: readonly PlanDefinition[] = [
  {
    id: "free",
    price: "$0",
    nameKey: "free",
    pricingDescriptionKey: "freeDesc",
    welcomeDescriptionKey: "welcomePlanFreeDesc",
    welcomeTokensKey: "welcomePlanFreeTokens",
    purchasable: false,
  },
  {
    id: "pro",
    price: "$19.99",
    nameKey: "pro",
    pricingDescriptionKey: "proDesc",
    welcomeDescriptionKey: "welcomePlanProDesc",
    welcomeTokensKey: "welcomePlanProTokens",
    highlighted: true,
    purchasable: true,
  },
  {
    id: "high",
    price: "$49.99",
    nameKey: "high",
    pricingDescriptionKey: "highDesc",
    welcomeDescriptionKey: "welcomePlanHighDesc",
    welcomeTokensKey: "welcomePlanHighTokens",
    purchasable: true,
  },
]

export const TOKEN_PACKS = [
  { id: "tokens-10", amountKey: "tokens10" as TranslationKey, price: "$9.99" },
  { id: "tokens-50", amountKey: "tokens50" as TranslationKey, price: "$49.99" },
  { id: "tokens-100", amountKey: "tokens100" as TranslationKey, price: "$89.99" },
] as const

export function canPurchasePlan(plan: PlanDefinition, currentPlan: string): boolean {
  return plan.purchasable && plan.id !== currentPlan
}
