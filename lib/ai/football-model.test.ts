import { describe, expect, it } from "vitest"
import {
  buildFootballPreMatchFeatures,
  predictFootballFromExpectedGoals,
  predictFootballMatch,
} from "./football-model"

const kickoffAt = "2026-08-30T16:00:00.000Z"

const history = [
  { id: "1", kickoffAt: "2026-08-02T16:00:00.000Z", homeTeamId: "home", awayTeamId: "weak", homeGoals: 3, awayGoals: 0 },
  { id: "2", kickoffAt: "2026-08-05T16:00:00.000Z", homeTeamId: "rival", awayTeamId: "home", homeGoals: 0, awayGoals: 2 },
  { id: "3", kickoffAt: "2026-08-08T16:00:00.000Z", homeTeamId: "home", awayTeamId: "mid", homeGoals: 2, awayGoals: 0 },
  { id: "4", kickoffAt: "2026-08-10T16:00:00.000Z", homeTeamId: "weak", awayTeamId: "away", homeGoals: 0, awayGoals: 1 },
  { id: "5", kickoffAt: "2026-08-13T16:00:00.000Z", homeTeamId: "away", awayTeamId: "rival", homeGoals: 0, awayGoals: 2 },
  { id: "6", kickoffAt: "2026-08-16T16:00:00.000Z", homeTeamId: "mid", awayTeamId: "away", homeGoals: 2, awayGoals: 0 },
  { id: "7", kickoffAt: "2026-08-19T16:00:00.000Z", homeTeamId: "home", awayTeamId: "away", homeGoals: 2, awayGoals: 0 },
  { id: "8", kickoffAt: "2026-08-22T16:00:00.000Z", homeTeamId: "away", awayTeamId: "weak", homeGoals: 1, awayGoals: 0 },
]

describe("statistical football model", () => {
  it("turns historical results into a reproducible 1X2 forecast without market inputs", () => {
    const features = buildFootballPreMatchFeatures({
      eventId: "fixture-1",
      kickoffAt,
      home: { id: "home", name: "Home" },
      away: { id: "away", name: "Away" },
      history,
    })
    const forecast = predictFootballMatch(features)

    expect(forecast.probabilities.Home).toBeGreaterThan(forecast.probabilities.Away)
    expect(Object.values(forecast.probabilities).reduce((sum, value) => sum + value, 0)).toBe(100)
    expect(forecast.marketUsed).toBe(false)
    expect(forecast.formulaVersion).toBe("AiCarry Statistical Football Model v3")
  })

  it("derives the draw from the goal distribution instead of a fixed edge range", () => {
    const lowScoring = predictFootballFromExpectedGoals({ homeExpectedGoals: 0.65, awayExpectedGoals: 0.65 })
    const highScoring = predictFootballFromExpectedGoals({ homeExpectedGoals: 2.1, awayExpectedGoals: 2.1 })

    expect(lowScoring.draw).toBeGreaterThan(highScoring.draw)
    expect(lowScoring.home).toBeCloseTo(lowScoring.away, 8)
    expect(highScoring.home + highScoring.draw + highScoring.away).toBeCloseTo(1, 8)
  })
})
