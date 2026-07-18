import { describe, expect, it, vi } from "vitest"
import { buildSupportMailto, copySupportAddress } from "./support"

describe("support email handoff", () => {
  it("opens a localized general-support draft with the AiCarry address prefilled", () => {
    const href = buildSupportMailto({ lang: "ru", pageUrl: "https://aicarry.online/chat" })

    expect(href).toBe(
      "mailto:support@aicarry.online?subject=AiCarry%20%E2%80%94%20%D0%BF%D0%BE%D0%B4%D0%B4%D0%B5%D1%80%D0%B6%D0%BA%D0%B0&body=%D0%97%D0%B4%D1%80%D0%B0%D0%B2%D1%81%D1%82%D0%B2%D1%83%D0%B9%D1%82%D0%B5%2C%20%D0%BF%D0%BE%D0%B4%D0%B4%D0%B5%D1%80%D0%B6%D0%BA%D0%B0%20AiCarry!%0A%0A%D0%9E%D0%BF%D0%B8%D1%88%D0%B8%D1%82%D0%B5%20%D0%BF%D1%80%D0%BE%D0%B1%D0%BB%D0%B5%D0%BC%D1%83%3A%0A%0A%0A%D0%A1%D1%82%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B0%3A%20https%3A%2F%2Faicarry.online%2Fchat",
    )
  })

  it("includes the selected plan and renewal state in payment support", () => {
    const href = buildSupportMailto({
      kind: "payment",
      lang: "ru",
      pageUrl: "https://aicarry.online/chat",
      productId: "plan-pro",
      productName: "Pro",
      price: "9 990 ₸",
      autoRenew: true,
    })
    const query = new URL(href).searchParams

    expect(query.get("subject")).toBe("AiCarry — вопрос по оплате: Pro")
    expect(query.get("body")).toContain("Товар: Pro")
    expect(query.get("body")).toContain("ID товара: plan-pro")
    expect(query.get("body")).toContain("Стоимость: 9 990 ₸")
    expect(query.get("body")).toContain("Автопродление: да")
  })

  it("copies the support address through a fallback when Clipboard API is unavailable", async () => {
    const fallbackCopy = vi.fn(() => true)

    await expect(copySupportAddress({ fallbackCopy })).resolves.toBe(true)
    expect(fallbackCopy).toHaveBeenCalledWith("support@aicarry.online")
  })
})
