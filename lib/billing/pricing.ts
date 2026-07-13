import type { Lang } from "../preferences"
import { CATALOG_PRICES, type CatalogProductId, type Currency } from "./catalog"
import { LOCALE_TAGS } from "../localization"

export type { CatalogProductId, Currency } from "./catalog"

const EURO_COUNTRIES = new Set(["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"])
const LANGUAGE_REGION: Partial<Record<string, string>> = { de: "DE", es: "ES", fr: "FR", pt: "BR", tr: "TR", ru: "RU" }

function currencyForCountry(country: string | null | undefined): Currency | null {
  const code = country?.trim().toUpperCase()
  if (!code) return null
  if (code === "KZ") return "KZT"
  if (code === "RU") return "RUB"
  if (code === "GB") return "GBP"
  if (code === "BR") return "BRL"
  if (code === "TR") return "TRY"
  if (code === "CA") return "CAD"
  if (code === "MX") return "MXN"
  if (code === "JP") return "JPY"
  if (code === "AU") return "AUD"
  if (code === "CH" || code === "LI") return "CHF"
  if (EURO_COUNTRIES.has(code)) return "EUR"
  if (code === "US") return "USD"
  return null
}

export function resolveCurrency(countryCode?: string | null, languages: readonly string[] = []): Currency {
  const fromHeader = currencyForCountry(countryCode)
  if (fromHeader) return fromHeader
  for (const language of languages) {
    const normalized = language.replace("_", "-")
    const [primary, region] = normalized.split("-")
    const fromLocale = currencyForCountry(region ?? LANGUAGE_REGION[primary.toLowerCase()])
    if (fromLocale) return fromLocale
  }
  return "USD"
}

export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return []

  return header
    .split(",")
    .map((part, index) => {
      const [tag, ...parameters] = part.trim().split(";")
      const qualityParameter = parameters.find((parameter) => parameter.trim().startsWith("q="))
      const quality = qualityParameter ? Number(qualityParameter.trim().slice(2)) : 1
      return { tag: tag.trim(), quality: Number.isFinite(quality) ? quality : 0, index }
    })
    .filter(({ tag, quality }) => tag.length > 0 && tag !== "*" && quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map(({ tag }) => tag)
    .filter((tag, index, values) => values.indexOf(tag) === index)
}

export function getChargeAmount(productId: CatalogProductId, currency: Currency): number {
  return Math.floor(CATALOG_PRICES[currency][productId])
}

export function formatCatalogPrice(productId: CatalogProductId, currency: Currency, lang: Lang): string {
  const amount = getChargeAmount(productId, currency)
  const wholeCurrency = currency === "KZT" || currency === "RUB" || currency === "TRY" || currency === "MXN" || currency === "JPY"
  return new Intl.NumberFormat(LOCALE_TAGS[lang], {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: wholeCurrency ? 0 : 2,
    maximumFractionDigits: wholeCurrency ? 0 : 2,
  }).format(amount)
}
