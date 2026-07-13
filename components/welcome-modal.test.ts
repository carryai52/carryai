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
})
