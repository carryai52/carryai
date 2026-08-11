import { describe, expect, it } from "vitest"
import type { HistoricalFootballMatch } from "./forecast-engine"
import {
  baseballForecastService,
  basketballForecastService,
  hockeyForecastService,
  nflRegularForecastService,
  teamSportForecastService,
} from "./team-sport-forecast-service"
import { buildFrozenForecastPresentation } from "./final-frozen-forecast"

const history: HistoricalFootballMatch[] = [
  ["h1", "home", "x1", 105, 92],
  ["h2", "x2", "home", 88, 101],
  ["h3", "home", "x3", 110, 103],
  ["a1", "away", "x4", 96, 94],
  ["a2", "x5", "away", 102, 91],
  ["a3", "away", "x6", 89, 99],
].map(([id, homeTeamId, awayTeamId, homeGoals, awayGoals], index) => ({
  id: String(id),
  kickoffAt: `2031-08-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
  homeTeamId: String(homeTeamId),
  awayTeamId: String(awayTeamId),
  homeGoals: Number(homeGoals),
  awayGoals: Number(awayGoals),
  provider: "test",
  status: "finished",
  isPreseason: false,
}))

const input = {
  eventId: "event-1",
  home: { id: "home", name: "Home" },
  away: { id: "away", name: "Away" },
  history,
  sources: [{ source: "test", detail: "completed results" }],
}

describe("sport-specific team forecast services", () => {
  it("does not disguise one generic Elo implementation as four sports", () => {
    const forecasts = [
      basketballForecastService.calculateBasketball(input),
      nflRegularForecastService.calculateNfl(input),
      hockeyForecastService.calculateHockey(input),
      baseballForecastService.calculateBaseball(input),
    ]

    expect(new Set(forecasts.map((forecast) => forecast.formulaVersion)).size).toBe(4)
    expect(forecasts.map((forecast) => forecast.features.model)).toEqual([
      "basketball-margin",
      "nfl-regular-margin",
      "hockey-goal-distribution",
      "baseball-run-distribution",
    ])
    for (const forecast of forecasts) {
      expect(forecast.features.model).not.toContain("elo")
      expect(Object.values(forecast.probabilities).reduce((sum, value) => sum + value, 0)).toBe(100)
      expect(forecast.marketUsed).toBe(false)
    }
  })

  it("represents unavailable advanced inputs as unavailable instead of a fake zero", () => {
    const forecast = basketballForecastService.calculateBasketball(input)
    expect(forecast.features.featureAvailability?.playerAvailability).toMatchObject({
      available: false,
      confidence: 0,
      evidenceIds: [],
      sourceType: "unavailable",
    })
    expect(forecast.features.featureAvailability?.opponentAdjustedRating).toMatchObject({
      available: false,
      confidence: 0,
      evidenceIds: [],
    })
    expect(forecast.signals.some((signal) => signal.id === "basketball:opponent-adjusted-strength")).toBe(false)
    expect(forecast.coverage).toBeLessThan(1)
    expect(forecast.coverage).toBeGreaterThan(0)
  })

  it("keeps basketball and baseball semantics separate", () => {
    const basketball = basketballForecastService.calculateBasketball(input)
    const baseball = baseballForecastService.calculateBaseball(input)

    expect(Object.keys(basketball.probabilities)).not.toContain("Draw")
    expect(basketball.features.featureAvailability?.pace).toMatchObject({ available: true })
    expect(baseball.features.featureAvailability?.startingPitcher).toMatchObject({ available: false })
    expect(baseball.features.featureAvailability).not.toHaveProperty("pace")
  })

  it("normalizes truncated score distributions and retains full-precision raw probabilities", () => {
    const baseball = baseballForecastService.calculateBaseball(input)
    expect(Object.values(baseball.rawProbabilities).reduce((sum, value) => sum + value, 0)).toBeCloseTo(100, 8)
    expect(Object.values(baseball.rawProbabilities).some((value) => !Number.isInteger(value))).toBe(true)
  })

  it("does not mix ODI history into the T20 model", () => {
    const odiHistory = history.map((match) => ({ ...match, competition: "One Day International" }))
    expect(() => teamSportForecastService.calculate({ ...input, history: odiHistory, sport: "cricket-t20" }))
      .toThrow("cricket_t20_statistical_data_unavailable")
  })

  it("recognizes supported full cricket competition names without mixing formats", () => {
    const cplHistory = history.map((match) => ({ ...match, competition: "Caribbean Premier League" }))
    const iplHistory = history.map((match) => ({ ...match, competition: "Indian Premier League" }))
    const ashesHistory = history.map((match) => ({
      ...match,
      competition: "The Ashes",
      outcome: match.homeGoals > match.awayGoals ? "home" as const : "away" as const,
    }))
    expect(teamSportForecastService.calculate({ ...input, history: cplHistory, sport: "cricket-t20" }).formulaVersion)
      .toBe("AiCarry Cricket T20 Form Model v1")
    expect(teamSportForecastService.calculate({ ...input, history: iplHistory, sport: "cricket-t20" }).formulaVersion)
      .toBe("AiCarry Cricket T20 Form Model v1")
    expect(teamSportForecastService.calculate({ ...input, history: ashesHistory, sport: "cricket-test" }).formulaVersion)
      .toBe("AiCarry Cricket Test Outcome Model v1")
  })

  it("uses provider-authored Test outcomes instead of comparing innings totals", () => {
    const testHistory = history.map((match, index) => ({
      ...match,
      competition: "Test Match",
      outcome: index < 2 ? "draw" as const : match.homeGoals > match.awayGoals ? "home" as const : "away" as const,
    }))
    const forecast = teamSportForecastService.calculate({ ...input, history: testHistory, sport: "cricket-test" })
    expect(forecast.features.featureAvailability?.drawRate).toMatchObject({ available: true })
    expect(forecast.probabilities.Draw).toBeGreaterThan(8)
  })

  it("does not classify unknown American-football history as regular season", () => {
    const unknownSeason = history.map((match) => {
      const copy = { ...match }
      delete copy.isPreseason
      return copy
    })
    expect(() => nflRegularForecastService.calculateNfl({ ...input, history: unknownSeason }))
      .toThrow("american_football_statistical_data_unavailable")
  })

  it("does not let bookmaker fields alter a frozen sport prediction", () => {
    const baseline = basketballForecastService.calculateBasketball(input)
    const withIgnoredMarketPayload = basketballForecastService.calculateBasketball({
      ...input,
      odds: { Home: 1.2, Away: 5.5 },
    } as typeof input)

    expect(withIgnoredMarketPayload.probabilities).toEqual(baseline.probabilities)
    expect(withIgnoredMarketPayload.marketUsed).toBe(false)
  })

  it("passes sport-specific signal IDs to the explanation boundary", () => {
    const forecast = basketballForecastService.calculateBasketball(input)
    const presentation = buildFrozenForecastPresentation({
      locale: "en",
      mode: "medium",
      exactEvent: {
        eventId: forecast.eventId,
        sport: "Basketball",
        sportKey: "basketball_wnba",
        home: forecast.home,
        away: forecast.away,
        startTime: "2031-08-20T00:00:00Z",
      },
      forecast,
    })

    expect(presentation.modelSignals.map((signal) => signal.id)).toEqual(expect.arrayContaining([
      "basketball:model-strength",
      "basketball:recent-form",
      "basketball:home-factor",
    ]))
  })
})
