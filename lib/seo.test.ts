import { describe, expect, it } from "vitest"
import robots from "../app/robots"
import sitemap from "../app/sitemap"
import { createPageMetadata, serializeJsonLd } from "./seo"

describe("technical SEO", () => {
  it("builds absolute self-canonical and social metadata", () => {
    const metadata = createPageMetadata({
      title: "Политика конфиденциальности",
      description: "Описание страницы",
      path: "/privacy",
      type: "article",
      absoluteTitle: true,
    })

    expect(metadata.alternates?.canonical).toBe("https://aicarry.online/privacy")
    expect(metadata.title).toMatchObject({ absolute: expect.any(String) })
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: "https://aicarry.online/privacy",
      siteName: "AiCarry",
    })
  })

  it("publishes crawl rules and only real public URLs", () => {
    const rules = robots()
    const urls = sitemap().map((entry) => entry.url)

    expect(rules).toMatchObject({
      sitemap: "https://aicarry.online/sitemap.xml",
      host: "https://aicarry.online",
    })
    expect(urls).toEqual([
      "https://aicarry.online/",
      "https://aicarry.online/terms",
      "https://aicarry.online/privacy",
      "https://aicarry.online/refund",
    ])
    expect(urls.some((url) => /admin|api|sign-in|billing|chat/u.test(url))).toBe(false)
  })

  it("escapes JSON-LD so embedded scripts cannot be terminated", () => {
    const json = serializeJsonLd({ value: "</script><script>alert(1)</script>&" })

    expect(json).not.toContain("<")
    expect(json).not.toContain("&")
    expect(JSON.parse(json)).toEqual({ value: "</script><script>alert(1)</script>&" })
  })
})
