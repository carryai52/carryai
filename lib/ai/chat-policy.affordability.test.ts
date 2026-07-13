import { describe, expect, it } from "vitest"
import { selectAffordableMode } from "./chat-policy"

describe("selectAffordableMode", () => {
  it("keeps the preferred mode when the balance covers it", () => {
    expect(selectAffordableMode(5, "medium")).toBe("medium")
  })

  it("falls back to instant when medium is unaffordable", () => {
    expect(selectAffordableMode(2, "medium")).toBe("instant")
  })

  it("returns null when no analysis mode is affordable", () => {
    expect(selectAffordableMode(0, "medium")).toBeNull()
  })
})
