import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("welcome modal presentation", () => {
  const source = readFileSync(join(process.cwd(), "components/welcome-modal.tsx"), "utf8")

  it("does not highlight Pro in the initial consent window", () => {
    expect(source).not.toContain("plan.highlighted")
  })

  it("uses a compact two-column request-cost layout", () => {
    expect(source).toContain("grid-cols-2")
  })

  it("keeps the unchecked consent control clearly visible", () => {
    expect(source).toContain("border-foreground/60")
  })

  it("does not repeat the about-service marketing block", () => {
    expect(source).not.toContain('t("welcomeAboutTitle")')
    expect(source).not.toContain('t("welcomeAboutText")')
    expect(source).not.toContain("Info")
  })

  it("persists authenticated consent before closing", () => {
    expect(source).toContain('fetch("/api/profile/consent"')
    expect(source).toContain('method: "POST"')
    expect(source).toContain("CURRENT_LEGAL_VERSION")
    expect(source).toContain("accepted: true")
  })
})
