import { describe, expect, it } from "vitest"
import { getModeCost, normalizeAnalysisMode } from "./chat-policy"

describe("chat policy", () => {
  it.each([
    ["instant", 1],
    ["medium", 3],
    ["high", 5],
    ["full", 10],
  ] as const)("charges %s mode correctly", (mode, expectedCost) => {
    expect(getModeCost(mode)).toBe(expectedCost)
  })

  it("falls back to medium for untrusted request values", () => {
    expect(normalizeAnalysisMode("unknown")).toBe("medium")
    expect(normalizeAnalysisMode(null)).toBe("medium")
  })
})
