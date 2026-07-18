import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("chat theme integration", () => {
  const source = readFileSync(join(process.cwd(), "components/chat-area.tsx"), "utf8")

  it("uses semantic theme colours at the chat call site", () => {
    expect(source).not.toContain("bg-[#08090b]")
    expect(source).not.toContain("text-white")
    expect(source).not.toContain("border-white")
    expect(source).toContain("bg-background")
  })

  it("keeps the restored tactile controls and requested disclaimer", () => {
    expect(source).toContain("btn-3d")
    expect(source).toContain('t("title")')
    expect(source).toContain('t("chatDisclaimer")')
  })

  it("renders sources in the same tactile card style", () => {
    const messagesSource = readFileSync(join(process.cwd(), "components/chat-messages.tsx"), "utf8")
    expect(messagesSource).toContain('className="card-3d group')
  })

  it("loads the cross-sport featured match and inserts its complete prompt", () => {
    expect(source).toContain('fetch(`/api/sports/featured-match?')
    expect(source).toContain("featuredMatch?.prompt")
    expect(source).toContain("featuredMatch?.label")
    expect(source).toContain("payload.refreshAt")
    expect(source).toContain("window.setTimeout(loadFeaturedMatch, refreshDelay)")
    expect(source).not.toContain("window.setInterval(loadFeaturedMatch")
  })

  it("waits for the browser timezone before the first featured-match request", () => {
    expect(source).toContain('useState<string | null>(null)')
    expect(source).toContain("if (!timeZone) return")
    expect(source).not.toContain('useState("UTC")')
  })
})
