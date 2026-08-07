import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./model-store", () => ({
  calibratedProbabilities: vi.fn(async ({ probabilities }: { probabilities: Record<string, number> }) => probabilities),
  getHistoryImportProgress: vi.fn(),
  listPendingFootballForecasts: vi.fn(),
  loadHistoricalMatchesForTeams: vi.fn(async () => []),
  persistHistoricalMatches: vi.fn(),
  persistStatisticalForecast: vi.fn(),
  recordModelResult: vi.fn(),
  rebuildModelMetrics: vi.fn(),
  saveHistoryImportProgress: vi.fn(),
}))

import { calculateServerForecast } from "./statistical-forecast-service"
import { searchAnyTeamData } from "./sports-tools"
import { serverForecastRequestFromConfirmedEvent } from "./server-forecast-request"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("server statistical forecast dispatch", () => {
  it("keeps a server-confirmed WNBA featured event out of API-Football and shares TheSportsDB history", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("thesportsdb.com") && url.includes("searchteams.php")) {
        const team = url.includes("Indiana")
          ? { idTeam: "wnba-fever", strTeam: "Indiana Fever" }
          : { idTeam: "wnba-aces", strTeam: "Las Vegas Aces" }
        return { ok: true, json: async () => ({ teams: [team] }) }
      }
      if (url.includes("thesportsdb.com") && url.includes("eventslast.php")) {
        const fever = url.includes("wnba-fever")
        const teamId = fever ? "wnba-fever" : "wnba-aces"
        const teamName = fever ? "Indiana Fever" : "Las Vegas Aces"
        return {
          ok: true,
          json: async () => ({
            results: [0, 1, 2].map((index) => ({
              idEvent: `${teamId}-${index}`,
              strTimestamp: `2031-08-${String(10 - index).padStart(2, "0")}T00:00:00Z`,
              idHomeTeam: index % 2 === 0 ? teamId : `opponent-${index}`,
              idAwayTeam: index % 2 === 0 ? `opponent-${index}` : teamId,
              strHomeTeam: index % 2 === 0 ? teamName : `Opponent ${index}`,
              strAwayTeam: index % 2 === 0 ? `Opponent ${index}` : teamName,
              intHomeScore: index % 2 === 0 ? "91" : "82",
              intAwayScore: index % 2 === 0 ? "82" : "90",
            })),
          }),
        }
      }
      return { ok: true, json: async () => ({ errors: [], response: [] }) }
    })
    vi.stubGlobal("fetch", fetchMock)

    const request = serverForecastRequestFromConfirmedEvent({
      eventId: "wnba-fever-aces",
      sport: "basketball",
      sportKey: "basketball_wnba",
      home: "Indiana Fever",
      away: "Las Vegas Aces",
      startTime: "2031-08-19T12:00:00Z",
      isUpcoming: true,
    })
    expect(request).toMatchObject({ sport: "basketball", sportKey: "basketball_wnba" })

    const forecast = await calculateServerForecast(request!)
    const sameSnapshotForecast = await calculateServerForecast(request!)

    expect(forecast.formulaVersion).toBe("AiCarry Statistical Rating Model v2")
    expect(sameSnapshotForecast.probabilities).toEqual(forecast.probabilities)
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes("football.api-sports.io"))).toBe(false)

    await searchAnyTeamData({ teamName: "Indiana Fever", timeoutMs: 5_000 })
    expect(fetchMock.mock.calls).toHaveLength(4)
  })

  it("does not turn a tennis player order into a generic 55/45 forecast without player history", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ teams: [], results: [] }) }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(calculateServerForecast({
      eventId: "wta-sakkari-gauff",
      sport: "tennis",
      sportKey: "tennis_wta",
      home: "Maria Sakkari",
      away: "Coco Gauff",
      startTime: "2031-08-19T12:00:00Z",
    })).rejects.toThrow("statistical_data_unavailable")

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses the player and surface model when a tennis-specific snapshot is available", async () => {
    vi.stubEnv("CARRY_TENNIS_CONTEXT_URL", "https://tennis.example/context")
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        players: [
          { player: "Maria Sakkari", overallElo: 1710, surfaceElo: 1660, holdRate: 0.68, breakRate: 0.39, evidenceIds: ["tennis:1"] },
          { player: "Coco Gauff", overallElo: 1840, surfaceElo: 1790, holdRate: 0.7, breakRate: 0.44, evidenceIds: ["tennis:2"] },
        ],
      }),
    }))
    vi.stubGlobal("fetch", fetchMock)

    const forecast = await calculateServerForecast({
      eventId: "wta-sakkari-gauff-with-player-context",
      sport: "tennis",
      sportKey: "tennis_wta",
      home: "Maria Sakkari",
      away: "Coco Gauff",
      startTime: "2031-08-19T12:00:00Z",
    })

    const features = forecast.features as {
      model?: string
      featureAvailability?: Record<string, { available?: boolean }>
    }
    expect(features.model).toBe("tennis-player-model")
    expect(forecast.probabilities["Maria Sakkari"]).not.toBe(55)
    expect(features.featureAvailability?.surfaceElo).toMatchObject({ available: true })
  })

  it("fails closed for other individual sports until a sport-specific model exists", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    await expect(calculateServerForecast({
      eventId: "mma-fighter-a-fighter-b",
      sport: "mma",
      sportKey: "mma_mixed_martial_arts",
      home: "Fighter A",
      away: "Fighter B",
      startTime: "2031-08-19T12:00:00Z",
    })).rejects.toThrow("statistical_data_unavailable")

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("dispatches a confirmed NFL preseason event to the dedicated preseason service", async () => {
    vi.stubEnv("CARRY_NFL_PRESEASON_CONTEXT_URL", "")
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("searchteams.php")) {
        const team = url.includes("Patriots")
          ? { idTeam: "ne", strTeam: "New England Patriots" }
          : { idTeam: "nyg", strTeam: "New York Giants" }
        return { ok: true, json: async () => ({ teams: [team] }) }
      }
      if (url.includes("eventslast.php?id=ne")) {
        return { ok: true, json: async () => ({ results: [{ idEvent: "ne-1", strTimestamp: "2031-08-05T00:00:00Z", idHomeTeam: "ne", idAwayTeam: "other", strHomeTeam: "New England Patriots", strAwayTeam: "Other", intHomeScore: "24", intAwayScore: "13" }] }) }
      }
      if (url.includes("eventslast.php?id=nyg")) {
        return { ok: true, json: async () => ({ results: [{ idEvent: "nyg-1", strTimestamp: "2031-08-06T00:00:00Z", idHomeTeam: "other", idAwayTeam: "nyg", strHomeTeam: "Other", strAwayTeam: "New York Giants", intHomeScore: "21", intAwayScore: "14" }] }) }
      }
      return { ok: false, json: async () => ({}) }
    })
    vi.stubGlobal("fetch", fetchMock)

    const forecast = await calculateServerForecast({
      eventId: "nfl-preseason-patriots-giants",
      sport: "American Football",
      sportKey: "americanfootball_nfl_preseason",
      tournament: "NFL Preseason",
      home: "New England Patriots",
      away: "New York Giants",
      startTime: "2031-08-20T00:00:00Z",
    })

    expect(forecast.formulaVersion).toBe("AiCarry NFL Preseason Model v1")
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes("football.api-sports.io"))).toBe(false)
  })
})
