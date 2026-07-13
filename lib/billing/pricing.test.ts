import { describe, expect, it } from "vitest"
import { formatCatalogPrice, resolveCurrency } from "./pricing"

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

  it("formats the localized commercial price", () => {
    expect(formatCatalogPrice("plan-pro", "KZT", "ru")).toContain("₸")
    expect(formatCatalogPrice("plan-pro", "EUR", "de")).toContain("€")
  })
})
