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
  it("creates editable drafts for X and Threads", () => {
    const drafts = generateSocialDrafts(prediction)
    expect(drafts.map((draft) => draft.platform)).toEqual(["x", "threads"])
    expect(drafts[0].content.length).toBeLessThanOrEqual(280)
    expect(drafts[1].content).toContain("Chelsea allows chances away")
    expect(drafts.every((draft) => draft.content.includes("не гарантирует результат"))).toBe(true)
  })

  it("preserves the disclaimer and platform limits for long Unicode input", () => {
    const drafts = generateSocialDrafts({ ...prediction, reasons: ["⚽".repeat(500)] })
    expect(drafts[0].content.length).toBeLessThanOrEqual(280)
    expect(drafts[1].content.length).toBeLessThanOrEqual(500)
    expect(drafts.every((draft) => draft.content.endsWith("не гарантирует результат."))).toBe(true)
  })
})
