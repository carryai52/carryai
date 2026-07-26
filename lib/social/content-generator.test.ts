import { describe, expect, it } from "vitest"
import { generateSocialDrafts } from "./content-generator"

const prediction = {
  sport: "football",
  league: "Premier League",
  homeTeam: "Arsenal",
  awayTeam: "Chelsea",
  startsAt: "2026-07-25T18:00:00Z",
  prediction: "Arsenal or draw",
  probability: 0.72,
  reasons: ["Strong home form", "Chelsea allows chances away"],
}

describe("generateSocialDrafts", () => {
  it("creates an editable Threads draft", () => {
    const drafts = generateSocialDrafts(prediction)
    expect(drafts.map((draft) => draft.platform)).toEqual(["threads"])
    expect(drafts[0].content).toContain("Chelsea allows chances away")
    expect(drafts[0].content).toContain("не гарантирует результат")
  })

  it("preserves the disclaimer and platform limit for long Unicode input", () => {
    const drafts = generateSocialDrafts({ ...prediction, reasons: ["⚽".repeat(500)] })
    expect(drafts[0].content.length).toBeLessThanOrEqual(500)
    expect(drafts[0].content.endsWith("не гарантирует результат.")).toBe(true)
  })
})
