import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("profile menu", () => {
  const source = readFileSync(join(process.cwd(), "components", "profile-menu.tsx"), "utf8")

  it("opens support with a copied-address fallback when no mail app handles mailto", () => {
    expect(source).toContain("<SupportLink")
    expect(source).toContain('context={{ kind: "general" }}')
    expect(source).toContain("support@aicarry.online")
  })

  it("lets the signed-in user persist a nickname and avatar", () => {
    expect(source).toContain('fetch("/api/profile"')
    expect(source).toContain('method: "PATCH"')
    expect(source).toContain('accept="image/jpeg,image/png,image/webp"')
    expect(source).toContain("resizeAvatar")
  })

  it("adds only a compact timezone selector to the existing language and theme settings", () => {
    expect(source).toContain("saveTimeZonePreference")
    expect(source).toContain("TIME_ZONE_PREFERENCE_EVENT")
    expect(source).toContain("resolvedOptions().timeZone")
    expect(source).toContain('id="settings-time-zone"')
    expect(source).not.toContain("savePreferredAnalysisMode")
    expect(source).not.toContain("settings-sidebar")
  })

  it("shows each plan token allowance without wrapping the billing period", () => {
    expect(source).toContain("tokens: formatPlanTokenAllowance(plan, t)")
    expect(source).toContain("{plan.tokens}")
    expect(source).toContain("whitespace-nowrap")
  })
})
