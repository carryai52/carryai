import { describe, expect, it } from "vitest"
import { calculateEsportsSeriesForecast } from "./esports-forecast-service"

describe("calculateEsportsSeriesForecast", () => {
  it("uses completed series form without inventing a home advantage", () => {
    const common = {
      eventId: "cs2-match",
      sportProfile: "esports-cs2" as const,
      home: "BIG",
      away: "Aurora Gaming",
    }
    const balanced = calculateEsportsSeriesForecast({
      ...common,
      homeSeries: [true, false, true, false, true],
      awaySeries: [true, false, true, false, true],
    })
    expect(balanced.probabilities).toEqual({ BIG: 50, "Aurora Gaming": 50 })
    expect(balanced.features.homeAdvantage).toBeUndefined()

    const separated = calculateEsportsSeriesForecast({
      ...common,
      homeSeries: [true, true, true, true, false, true, true, false],
      awaySeries: [false, false, true, false, false, true, false, false],
    })
    expect(separated.probabilities.BIG).toBeGreaterThan(60)
    expect(separated.signals.some((signal) => signal.id === "esports:recent-form")).toBe(true)

    const shallow = calculateEsportsSeriesForecast({
      ...common,
      homeSeries: [true],
      awaySeries: [false],
    })
    expect(shallow.probabilities.BIG).toBeLessThanOrEqual(55)
  })
})
