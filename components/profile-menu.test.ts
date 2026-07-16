import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("profile menu", () => {
  const source = readFileSync(join(process.cwd(), "components", "profile-menu.tsx"), "utf8")

  it("opens support in the user's mail app with the support address prefilled", () => {
    expect(source).toContain("mailto:support@aicarry.online?subject=")
    expect(source).toContain('target="_self"')
    expect(source).toContain('aria-label={t("support")}')
  })

  it("lets the signed-in user persist a nickname and avatar", () => {
    expect(source).toContain('fetch("/api/profile"')
    expect(source).toContain('method: "PATCH"')
    expect(source).toContain('accept="image/jpeg,image/png,image/webp"')
    expect(source).toContain("resizeAvatar")
  })
})
