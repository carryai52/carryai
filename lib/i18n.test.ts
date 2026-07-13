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
    expect(detectPreferredTheme("light", true)).toBe("light")
  })

  it("falls back to the operating-system preference", () => {
    expect(detectPreferredTheme(null, true)).toBe("dark")
    expect(detectPreferredTheme(null, false)).toBe("light")
  })
})
