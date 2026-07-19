import type { Lang } from "@/lib/preferences"

export const PAID_PRODUCT_IDS = [
  "plan-pro",
  "plan-high",
  "tokens-10",
  "tokens-50",
  "tokens-100",
] as const

export type PaidProductId = (typeof PAID_PRODUCT_IDS)[number]

// `crypto` remains in the stored union so historic orders/webhooks can still
// be reconciled, but it is intentionally absent from accepted checkout modes.
export const CHECKOUT_MODES = ["local"] as const
export const HISTORICAL_CHECKOUT_MODES = ["local", "crypto"] as const
export type CheckoutMode = (typeof HISTORICAL_CHECKOUT_MODES)[number]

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
    tokenGrant: 150,
    accessDays: 30,
    whopProductId: "prod_NsStFm9HFWhCI",
    title: "aicarry High — 30 days",
    description: "30 days of High access with 150 analysis tokens.",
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

type CheckoutCopy = Readonly<{
  days: string
  planDescription: (plan: "Pro" | "High", tokens: number) => string
  tokenTitle: (tokens: number) => string
  tokenDescription: (tokens: number) => string
}>

const checkoutCopy: Record<Lang, CheckoutCopy> = {
  ru: {
    days: "30 дней",
    planDescription: (plan, tokens) => `30 дней доступа ${plan} и ${tokens} токенов для спортивного анализа.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} токенов`,
    tokenDescription: (tokens) => `${tokens} токенов для спортивного анализа будут добавлены на ваш баланс AiCarry.`,
  },
  en: {
    days: "30 days",
    planDescription: (plan, tokens) => `30 days of ${plan} access with ${tokens} sports-analysis tokens.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} tokens`,
    tokenDescription: (tokens) => `${tokens} sports-analysis tokens will be added to your AiCarry balance.`,
  },
  es: {
    days: "30 días",
    planDescription: (plan, tokens) => `30 días de acceso ${plan} con ${tokens} tokens de análisis deportivo.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} tokens`,
    tokenDescription: (tokens) => `Se añadirán ${tokens} tokens de análisis deportivo a tu saldo de AiCarry.`,
  },
  de: {
    days: "30 Tage",
    planDescription: (plan, tokens) => `30 Tage ${plan}-Zugang mit ${tokens} Tokens für Sportanalysen.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} Tokens`,
    tokenDescription: (tokens) => `${tokens} Tokens für Sportanalysen werden deinem AiCarry-Guthaben hinzugefügt.`,
  },
  fr: {
    days: "30 jours",
    planDescription: (plan, tokens) => `30 jours d’accès ${plan} avec ${tokens} jetons d’analyse sportive.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} jetons`,
    tokenDescription: (tokens) => `${tokens} jetons d’analyse sportive seront ajoutés à votre solde AiCarry.`,
  },
  pt: {
    days: "30 dias",
    planDescription: (plan, tokens) => `30 dias de acesso ${plan} com ${tokens} tokens de análise desportiva.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} tokens`,
    tokenDescription: (tokens) => `${tokens} tokens de análise desportiva serão adicionados ao seu saldo AiCarry.`,
  },
  tr: {
    days: "30 gün",
    planDescription: (plan, tokens) => `30 günlük ${plan} erişimi ve ${tokens} spor analizi tokenı.`,
    tokenTitle: (tokens) => `AiCarry — ${tokens} token`,
    tokenDescription: (tokens) => `AiCarry bakiyenize ${tokens} spor analizi tokenı eklenecek.`,
  },
}

export function getCheckoutProductCopy(productId: PaidProductId, lang: Lang): Readonly<{ title: string; description: string }> {
  const product = BILLING_PRODUCTS[productId]
  const copy = checkoutCopy[lang]
  if (product.kind === "plan") {
    const planName = product.plan === "high" ? "High" : "Pro"
    return {
      title: `AiCarry ${planName} — ${copy.days}`,
      description: copy.planDescription(planName, product.tokenGrant),
    }
  }

  return {
    title: copy.tokenTitle(product.tokenGrant),
    description: copy.tokenDescription(product.tokenGrant),
  }
}

const paidProductIds = new Set<string>(PAID_PRODUCT_IDS)
const checkoutModes = new Set<string>(HISTORICAL_CHECKOUT_MODES)

export function isPaidProductId(value: unknown): value is PaidProductId {
  return typeof value === "string" && paidProductIds.has(value)
}

export function isCheckoutMode(value: unknown): value is CheckoutMode {
  return typeof value === "string" && checkoutModes.has(value)
}
