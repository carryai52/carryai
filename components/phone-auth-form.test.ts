import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("phone auth legal flow", () => {
  const source = readFileSync(join(process.cwd(), "components", "phone-auth-form.tsx"), "utf8")

  it("does not collect an unbound consent before the user exists", () => {
    expect(source).not.toContain("auth-consent")
    expect(source).not.toContain("legalAccepted")
  })
})
