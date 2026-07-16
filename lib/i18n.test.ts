import { describe, expect, it } from "vitest"
import { detectPreferredLang, detectPreferredTheme } from "./i18n"

describe("detectPreferredLang", () => {
  it("keeps an explicit saved preference", () => {
    expect(detectPreferredLang(["en-US"], "ru")).toBe("ru")
  })

  it("uses Russian for Russian and neighbouring Cyrillic locales", () => {
    expect(detectPreferredLang(["kk-KZ", "en-US"])).toBe("ru")
  })

  it("uses English for other browser locales", () => {
    expect(detectPreferredLang(["ja-JP", "en-US"])).toBe("en")
  })

  it.each([
    ["es-MX", "es"],
    ["de-DE", "de"],
    ["fr-CA", "fr"],
    ["pt-BR", "pt"],
    ["tr-TR", "tr"],
  ] as const)("detects %s as %s", (browserLocale, expected) => {
    expect(detectPreferredLang([browserLocale])).toBe(expected)
  })

  it("keeps every supported saved language", () => {
    expect(detectPreferredLang(["en-US"], "fr")).toBe("fr")
  })
})

describe("detectPreferredTheme", () => {
  it("keeps an explicit saved preference", () => {
    expect(detectPreferredTheme("light")).toBe("light")
    expect(detectPreferredTheme("dark")).toBe("dark")
  })

  it("uses light as the product default without overriding an explicit choice", () => {
    expect(detectPreferredTheme(null)).toBe("light")
  })
})
