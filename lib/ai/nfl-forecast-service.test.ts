import { describe, expect, it } from "vitest"
import { renderFrozenForecastFallback } from "./final-frozen-forecast"
import { calculateNflPreseasonForecast } from "./nfl-forecast-service"

describe("NFL preseason forecast service", () => {
  it("uses verified preseason signals instead of the generic Elo forecast", () => {
    const forecast = calculateNflPreseasonForecast({
      eventId: "nfl-preseason-patriots-giants",
      home: "New England Patriots",
      away: "New York Giants",
      startTime: "2031-08-20T00:00:00Z",
      homeTeam: { id: "ne", name: "New England Patriots" },
      awayTeam: { id: "nyg", name: "New York Giants" },
      history: [
        { id: "ne-1", kickoffAt: "2031-08-05T00:00:00Z", homeTeamId: "ne", awayTeamId: "other-a", homeGoals: 24, awayGoals: 13, provider: "TheSportsDB", status: "finished" },
        { id: "nyg-1", kickoffAt: "2031-08-06T00:00:00Z", homeTeamId: "other-b", awayTeamId: "nyg", homeGoals: 21, awayGoals: 14, provider: "TheSportsDB", status: "finished" },
      ],
      context: {
        source: "verified NFL preseason feed",
        home: {
          strengthRating: 66,
          quarterbacks: {
            qb1: { status: "confirmed", projectedSnaps: 32 },
            qb2: { status: "expected", projectedSnaps: 20 },
            qb3: { status: "expected", projectedSnaps: 12 },
          },
          depthChart: "stable",
          rosterChangeScore: 0.25,
          injuryImpact: 0.15,
          coachPreseasonTendency: 0.4,
          previousSeasonEfficiency: 0.35,
          strengthOfSchedule: 0.2,
          rookieOrNewStaff: 0.1,
        },
        away: {
          strengthRating: 51,
          quarterbacks: {
            qb1: { status: "unstable" },
            qb2: { status: "unknown" },
            qb3: { status: "unknown" },
          },
          depthChart: "thin",
          rosterChangeScore: -0.1,
          injuryImpact: -0.3,
          coachPreseasonTendency: -0.2,
          previousSeasonEfficiency: -0.15,
          strengthOfSchedule: -0.1,
          rookieOrNewStaff: -0.1,
        },
      },
    })

    expect(forecast.formulaVersion).toBe("AiCarry NFL Preseason Model v1")
    expect(forecast.features.model).toBe("nfl-preseason-signals")
    expect(forecast.features.quarterback.home).toMatchObject({ status: "confirmed", projectedSnaps: 32 })
    expect(forecast.features.depthChart.away).toBe("thin")
    expect(forecast.features.quarterbacks.home.qb1).toMatchObject({ status: "confirmed", projectedSnaps: 32 })
    expect(forecast.features.presentationSignals.map((signal) => signal.kind)).toEqual(expect.arrayContaining([
      "quarterback",
      "depth-chart",
      "roster",
      "injuries",
      "coach-tendency",
      "previous-season-efficiency",
      "strength-of-schedule",
      "rookie-or-new-staff",
    ]))
    expect(forecast.probabilities["New England Patriots"]).toBeGreaterThan(forecast.probabilities["New York Giants"])
    expect(forecast.features.sources.some((source) => source.source === "verified NFL preseason feed")).toBe(true)

    const answer = renderFrozenForecastFallback({
      locale: "ru",
      mode: "full",
      exactEvent: { eventId: forecast.eventId, sport: "American Football", sportKey: "americanfootball_nfl_preseason", isUpcoming: true },
      forecast,
    })
    expect(answer).toContain("Ожидаемая ротация quarterback")
    expect(answer).not.toMatch(/nfl-preseason-signals|32|\b1320\b|\b1020\b/iu)
  })

  it("fails closed when neither NFL history nor verified preseason context exists", () => {
    expect(() => calculateNflPreseasonForecast({
      eventId: "nfl-preseason-empty",
      home: "Team A",
      away: "Team B",
      startTime: "2031-08-20T00:00:00Z",
      homeTeam: { id: "a", name: "Team A" },
      awayTeam: { id: "b", name: "Team B" },
      history: [],
    })).toThrow("nfl_preseason_statistical_data_unavailable")
  })
})
