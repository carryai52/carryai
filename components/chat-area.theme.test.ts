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
})
