import { describe, expect, it } from "vitest"
import { formatCatalogPrice, getChargeAmount, parseAcceptLanguage, resolveCurrency } from "./pricing"

describe("regional pricing", () => {
  it.each([
    ["KZ", "KZT"],
    ["RU", "RUB"],
    ["DE", "EUR"],
    ["FR", "EUR"],
    ["GB", "GBP"],
    ["BR", "BRL"],
    ["TR", "TRY"],
    ["CA", "CAD"],
    ["MX", "MXN"],
    ["JP", "JPY"],
    ["AU", "AUD"],
    ["CH", "CHF"],
    ["IN", "INR"],
    ["PL", "PLN"],
    ["SG", "SGD"],
    ["US", "USD"],
  ] as const)("maps %s to %s", (country, currency) => {
    expect(resolveCurrency(country)).toBe(currency)
  })

  it("uses the browser region when the country header is unavailable", () => {
    expect(resolveCurrency(null, ["ru-KZ"])).toBe("KZT")
  })

  it("falls back to the browser region when an unknown edge country is supplied", () => {
    expect(resolveCurrency("ZZ", ["en-GB"])).toBe("GBP")
  })

  it("parses Accept-Language values in client preference order", () => {
    expect(parseAcceptLanguage("de-DE,de;q=0.9,en-US;q=0.8")).toEqual(["de-DE", "de", "en-US"])
  })

  it("floors the actual major-unit amount charged to the customer", () => {
    expect(getChargeAmount("plan-pro", "USD")).toBe(19)
    expect(getChargeAmount("tokens-100", "EUR")).toBe(84)
    expect(getChargeAmount("plan-high", "KZT")).toBe(24_990)
    expect(getChargeAmount("tokens-50", "KZT")).toBe(19_990)
    expect(getChargeAmount("tokens-100", "KZT")).toBe(37_990)
    expect(getChargeAmount("plan-pro", "PLN")).toBe(79)
  })

  it("formats the localized commercial price", () => {
    expect(formatCatalogPrice("plan-pro", "KZT", "ru")).toContain("₸")
    expect(formatCatalogPrice("plan-pro", "EUR", "de")).toContain("€")
    expect(formatCatalogPrice("plan-pro", "USD", "en")).not.toContain("19.99")
    expect(formatCatalogPrice("plan-pro", "USD", "en")).not.toContain(".00")
  })
})
