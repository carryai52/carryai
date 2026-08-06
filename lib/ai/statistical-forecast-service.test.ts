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
        return { ok: true, json: async () => ({ results: [] }) }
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

    expect(forecast.formulaVersion).toBe("AiCarry Statistical Rating Model v2")
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes("football.api-sports.io"))).toBe(false)

    await searchAnyTeamData({ teamName: "Indiana Fever", timeoutMs: 5_000 })
    expect(fetchMock.mock.calls).toHaveLength(4)
  })
})
