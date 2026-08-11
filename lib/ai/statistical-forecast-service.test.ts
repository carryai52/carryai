import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./model-store", () => ({
  calibrationApplication: vi.fn(async ({ probabilities, modelVersion }: { probabilities: Record<string, number>; modelVersion: string }) => ({
    probabilities,
    calibrationVersion: `uncalibrated:${modelVersion}`,
    sampleCount: 0,
  })),
  calibratedProbabilities: vi.fn(async ({ probabilities }: { probabilities: Record<string, number> }) => probabilities),
  getHistoryImportProgress: vi.fn(),
  listHistoricalBacktestCandidates: vi.fn(async () => []),
  listPendingFootballForecasts: vi.fn(),
  listPendingSportForecasts: vi.fn(async () => []),
  loadFrozenForecastSnapshot: vi.fn(async () => null),
  loadHistoricalMatchesForTeams: vi.fn(async () => []),
  modelVersionMayServe: vi.fn(async () => true),
  persistHistoricalMatches: vi.fn(),
  persistFrozenForecastSnapshot: vi.fn(),
  persistStatisticalForecast: vi.fn(),
  recordModelResult: vi.fn(),
  rebuildModelMetrics: vi.fn(),
  saveHistoryImportProgress: vi.fn(),
  withFrozenForecastSnapshotLock: vi.fn(async (_key: string, task: () => Promise<unknown>) => task()),
}))

import * as modelStore from "./model-store"
import {
  calculateServerForecast,
  frozenForecastSnapshotKey,
  invalidateFrozenForecastForEvent,
  runHistoricalSportBacktests,
  settleExpiredFootballForecasts,
  settleExpiredSportForecasts,
} from "./statistical-forecast-service"
import { searchAnyTeamData } from "./sports-tools"
import { serverForecastRequestFromConfirmedEvent } from "./server-forecast-request"

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("server statistical forecast dispatch", () => {
  it("builds one cross-instance snapshot key independent of explanation mode", () => {
    const base = {
      eventId: "durable-snapshot-event",
      sport: "Basketball",
      sportKey: "basketball_wnba",
      home: "Home",
      away: "Away",
      startTime: "2032-02-20T00:00:00Z",
      dataSnapshotVersion: "verified-revision-7",
    }
    expect(frozenForecastSnapshotKey({ ...base, mode: "instant" } as typeof base))
      .toBe(frozenForecastSnapshotKey({ ...base, mode: "full" } as typeof base))
    expect(frozenForecastSnapshotKey({ ...base, dataSnapshotVersion: "verified-revision-8" }))
      .not.toBe(frozenForecastSnapshotKey(base))
  })

  it("settles non-football snapshots from sport results without querying odds", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "wnba-settlement",
      modelVersion: "AiCarry Basketball Margin Model v1",
      sport: "basketball",
      leagueId: "WNBA",
      kickoffAt: new Date("2030-07-10T00:00:00Z"),
      homeTeam: "Indiana Fever",
      awayTeam: "Las Vegas Aces",
    }])
    const fetchMock = vi.fn(async (_input: string | URL | Request) => {
      void _input
      return {
        ok: true,
        json: async () => ({
          events: [{
            idEvent: "sportsdb-result-1",
            strHomeTeam: "Indiana Fever",
            strAwayTeam: "Las Vegas Aces",
            strLeague: "WNBA",
            strTimestamp: "2030-07-10T00:00:00Z",
            strStatus: "Match Finished",
            intHomeScore: "92",
            intAwayScore: "88",
          }],
        }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 1 })
    expect(modelStore.recordModelResult).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "wnba-settlement",
      homeScore: 92,
      awayScore: 88,
      rebuildMetrics: false,
    }))
    expect(fetchMock.mock.calls.every(([input]) => !String(input).includes("the-odds-api"))).toBe(true)
  })

  it("settles a TheSportsDB soccer forecast only through TheSportsDB", async () => {
    vi.mocked(modelStore.listPendingFootballForecasts).mockResolvedValueOnce([{
      eventId: "sportsdb-soccer-settlement",
      modelVersion: "AiCarry Statistical Football Model v3",
      providerFixtureId: null,
      fixtureProvider: "TheSportsDB",
      leagueId: "Premier League",
      kickoffAt: new Date("2030-07-10T18:00:00Z"),
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
    }])
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      void input
      return {
        ok: true,
        json: async () => ({
          events: [{
            idEvent: "12345",
            strHomeTeam: "Arsenal",
            strAwayTeam: "Chelsea",
            strLeague: "English Premier League",
            strTimestamp: "2030-07-10T18:00:00Z",
            strStatus: "Match Finished",
            intHomeScore: "2",
            intAwayScore: "1",
          }],
        }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(settleExpiredFootballForecasts()).resolves.toEqual({ checked: 1, settled: 1 })
    expect(fetchMock).toHaveBeenCalled()
    expect(fetchMock.mock.calls.every(([input]) => String(input).includes("thesportsdb.com"))).toBe(true)
    expect(modelStore.recordModelResult).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "sportsdb-soccer-settlement",
      providerFixtureId: "12345",
      homeScore: 2,
      awayScore: 1,
    }))
  })

  it("rejects an API-Football result whose exact ID belongs to different teams", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    vi.mocked(modelStore.listPendingFootballForecasts).mockResolvedValueOnce([{
      eventId: "api-football-collision",
      modelVersion: "AiCarry Statistical Football Model v3",
      providerFixtureId: "777",
      fixtureProvider: "API-Football",
      leagueId: "39",
      kickoffAt: new Date("2030-07-10T18:00:00Z"),
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        errors: [],
        response: [{
          fixture: { id: 777, date: "2030-07-10T18:00:00Z", status: { short: "FT" } },
          league: { id: 39 },
          teams: { home: { id: 1, name: "Liverpool" }, away: { id: 2, name: "Everton" } },
          goals: { home: 3, away: 0 },
        }],
      }),
    })))

    await expect(settleExpiredFootballForecasts()).resolves.toEqual({ checked: 1, settled: 0 })
    expect(modelStore.recordModelResult).not.toHaveBeenCalled()
  })

  it("registers a chronological replay pass for every visible team-sport baseline", async () => {
    const result = await runHistoricalSportBacktests(1)
    expect(Object.keys(result.bySport)).toEqual([
      "basketball",
      "american-football",
      "hockey",
      "baseball",
      "cricket-t20",
      "cricket-odi",
      "cricket-test",
      "rugby",
      "volleyball",
      "handball",
      "nfl-preseason",
    ])
    expect(modelStore.listHistoricalBacktestCandidates).toHaveBeenCalledTimes(11)
    expect(result.forecasted).toBe(0)
  })

  it("excludes mislabeled cricket and NFL season targets from backtest calibration", async () => {
    vi.mocked(modelStore.listHistoricalBacktestCandidates).mockImplementation(async ({ sport }) => {
      if (sport !== "cricket-t20" && sport !== "american-football") return []
      return [{
        providerFixtureId: `${sport}-wrong-variant`,
        kickoffAt: new Date("2031-08-10T00:00:00Z"),
        leagueId: null,
        homeTeamId: "home",
        homeTeamName: "Home",
        awayTeamId: "away",
        awayTeamName: "Away",
        homeScore: 1,
        awayScore: 0,
        sourcePayload: sport === "cricket-t20"
          ? { competition: "One Day International" }
          : { competition: "NFL Preseason", isPreseason: true },
      }]
    })

    const result = await runHistoricalSportBacktests(1)
    expect(result.bySport["cricket-t20"].considered).toBe(0)
    expect(result.bySport["american-football"].considered).toBe(0)
    expect(modelStore.persistStatisticalForecast).not.toHaveBeenCalled()
    vi.mocked(modelStore.listHistoricalBacktestCandidates).mockResolvedValue([])
  })

  it("does not settle a same-team result from a different league", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "league-strict-settlement",
      modelVersion: "AiCarry Basketball Margin Model v1",
      sport: "basketball",
      leagueId: "WNBA",
      kickoffAt: new Date("2030-07-10T00:00:00Z"),
      homeTeam: "Indiana Fever",
      awayTeam: "Las Vegas Aces",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{
          idEvent: "wrong-league-result",
          strHomeTeam: "Indiana Fever",
          strAwayTeam: "Las Vegas Aces",
          strLeague: "International Friendly",
          strTimestamp: "2030-07-10T00:00:00Z",
          strStatus: "Match Finished",
          intHomeScore: "92",
          intAwayScore: "88",
        }],
      }),
    })))

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 0 })
    expect(modelStore.recordModelResult).not.toHaveBeenCalled()
  })

  it("rejects live scores and wrong-format cricket results during settlement", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "cricket-t20-settlement",
      modelVersion: "AiCarry Cricket T20 Form Model v1",
      sport: "cricket-t20",
      leagueId: null,
      kickoffAt: new Date("2030-07-10T00:00:00Z"),
      homeTeam: "Team A",
      awayTeam: "Team B",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [
          {
            idEvent: "live-t20",
            strHomeTeam: "Team A",
            strAwayTeam: "Team B",
            strLeague: "International T20",
            strTimestamp: "2030-07-10T00:00:00Z",
            strStatus: "In Progress",
            intHomeScore: "120",
            intAwayScore: "80",
          },
          {
            idEvent: "finished-odi",
            strHomeTeam: "Team A",
            strAwayTeam: "Team B",
            strLeague: "One Day International",
            strTimestamp: "2030-07-10T00:02:00Z",
            strStatus: "Match Finished",
            intHomeScore: "250",
            intAwayScore: "240",
          },
        ],
      }),
    })))

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 0 })
    expect(modelStore.recordModelResult).not.toHaveBeenCalled()
  })

  it("does not replace a known live provider fixture with another same-team result", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "doubleheader-settlement",
      providerFixtureId: "game-two",
      modelVersion: "AiCarry Baseball Run Distribution Model v1",
      sport: "baseball",
      leagueId: "MLB",
      kickoffAt: new Date("2030-07-10T22:00:00Z"),
      homeTeam: "Team A",
      awayTeam: "Team B",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [
          { idEvent: "game-one", strHomeTeam: "Team A", strAwayTeam: "Team B", strLeague: "MLB", strTimestamp: "2030-07-10T18:00:00Z", strStatus: "Match Finished", intHomeScore: "5", intAwayScore: "2" },
          { idEvent: "game-two", strHomeTeam: "Team A", strAwayTeam: "Team B", strLeague: "MLB", strTimestamp: "2030-07-10T22:00:00Z", strStatus: "In Progress", intHomeScore: "1", intAwayScore: "0" },
        ],
      }),
    })))

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 0 })
    expect(modelStore.recordModelResult).not.toHaveBeenCalled()
  })

  it("does not settle a known provider fixture whose league identity is wrong", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "known-id-wrong-league",
      providerFixtureId: "known-id",
      modelVersion: "AiCarry Basketball Margin Model v1",
      sport: "basketball",
      leagueId: "WNBA",
      kickoffAt: new Date("2030-07-10T22:00:00Z"),
      homeTeam: "Indiana Fever",
      awayTeam: "Las Vegas Aces",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{
          idEvent: "known-id",
          strHomeTeam: "Indiana Fever",
          strAwayTeam: "Las Vegas Aces",
          strLeague: "International Friendly",
          strTimestamp: "2030-07-10T22:00:00Z",
          strStatus: "Match Finished",
          intHomeScore: "90",
          intAwayScore: "80",
        }],
      }),
    })))

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 0 })
    expect(modelStore.recordModelResult).not.toHaveBeenCalled()
  })

  it("settles a Test cricket draw from the provider result instead of comparing totals", async () => {
    vi.mocked(modelStore.listPendingSportForecasts).mockResolvedValueOnce([{
      eventId: "test-draw-settlement",
      providerFixtureId: "test-draw",
      modelVersion: "AiCarry Cricket Test Outcome Model v1",
      sport: "cricket-test",
      leagueId: "Test Match",
      kickoffAt: new Date("2030-07-10T00:00:00Z"),
      homeTeam: "Australia",
      awayTeam: "India",
    }])
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{
          idEvent: "test-draw",
          strHomeTeam: "Australia",
          strAwayTeam: "India",
          strLeague: "Test Match",
          strTimestamp: "2030-07-10T00:00:00Z",
          strStatus: "Match Finished",
          strResult: "Match Drawn",
          intHomeScore: "500",
          intAwayScore: "420",
        }],
      }),
    })))

    await expect(settleExpiredSportForecasts()).resolves.toEqual({ checked: 1, settled: 1 })
    expect(modelStore.recordModelResult).toHaveBeenCalledWith(expect.objectContaining({ outcome: "draw" }))
  })

  it("keeps a server-confirmed WNBA featured event out of API-Football and shares TheSportsDB history", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("thesportsdb.com") && url.includes("searchteams.php")) {
        const team = url.includes("Indiana")
          ? { idTeam: "wnba-fever", strTeam: "Indiana Fever", strSport: "Basketball" }
          : { idTeam: "wnba-aces", strTeam: "Las Vegas Aces", strSport: "Basketball" }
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
      if (url.includes("thesportsdb.com") && url.includes("eventsnext.php")) {
        return {
          ok: true,
          json: async () => ({
            events: [{
              idEvent: "sportsdb-wnba-upcoming",
              strHomeTeam: "Indiana Fever",
              strAwayTeam: "Las Vegas Aces",
              strLeague: "WNBA",
              strTimestamp: "2031-08-19T12:00:00Z",
            }],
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

    expect(forecast.formulaVersion).toBe("AiCarry Basketball Margin Model v1")
    expect(sameSnapshotForecast.probabilities).toEqual(forecast.probabilities)
    invalidateFrozenForecastForEvent(request!.eventId)
    vi.mocked(modelStore.loadFrozenForecastSnapshot).mockResolvedValueOnce(forecast)
    const crossInstanceForecast = await calculateServerForecast(request!)
    expect(crossInstanceForecast.probabilities).toEqual(forecast.probabilities)
    expect(modelStore.persistFrozenForecastSnapshot).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes("football.api-sports.io"))).toBe(false)

    await searchAnyTeamData({ teamName: "Indiana Fever", timeoutMs: 5_000 })
    expect(modelStore.persistStatisticalForecast).toHaveBeenCalledWith(expect.objectContaining({
      providerFixtureId: "sportsdb-wnba-upcoming",
    }))
    expect(fetchMock.mock.calls).toHaveLength(6)
  })

  it("uses one frozen probability snapshot for every explanation mode", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("searchteams.php")) {
        const home = url.includes("Mode%20Home")
        return { ok: true, json: async () => ({ teams: [{ idTeam: home ? "mode-home" : "mode-away", strTeam: home ? "Mode Home" : "Mode Away", strSport: "Basketball" }] }) }
      }
      const home = url.includes("mode-home")
      const teamId = home ? "mode-home" : "mode-away"
      const teamName = home ? "Mode Home" : "Mode Away"
      return {
        ok: true,
        json: async () => ({
          results: [0, 1, 2].map((index) => ({
            idEvent: `${teamId}-${index}`,
            strTimestamp: `2032-02-0${index + 1}T00:00:00Z`,
            idHomeTeam: teamId,
            idAwayTeam: `mode-opponent-${index}`,
            strHomeTeam: teamName,
            strAwayTeam: `Mode Opponent ${index}`,
            intHomeScore: home ? "102" : "91",
            intAwayScore: home ? "94" : "97",
          })),
        }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)
    const base = {
      eventId: "mode-snapshot-basketball",
      sport: "Basketball",
      sportKey: "basketball_wnba",
      home: "Mode Home",
      away: "Mode Away",
      startTime: "2032-02-20T00:00:00Z",
    }

    const forecasts = await Promise.all(
      (["instant", "medium", "high", "full"] as const).map((mode) => (
        calculateServerForecast({ ...base, mode } as typeof base)
      )),
    )
    expect(forecasts.map((forecast) => forecast.probabilities)).toEqual([
      forecasts[0].probabilities,
      forecasts[0].probabilities,
      forecasts[0].probabilities,
      forecasts[0].probabilities,
    ])
    const revisedSnapshot = await calculateServerForecast({ ...base, dataSnapshotVersion: "verified-lineup-revision-2" })
    expect(revisedSnapshot).not.toBe(forecasts[0])
    expect(revisedSnapshot.probabilities).toEqual(forecasts[0].probabilities)
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it("runs a TheSportsDB-confirmed football fixture through the football model, never generic Elo", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("searchteams.php")) {
        const home = url.includes("Fallback%20Home")
        return { ok: true, json: async () => ({ teams: [{ idTeam: home ? "fb-home" : "fb-away", strTeam: home ? "Fallback Home" : "Fallback Away", strSport: "Soccer" }] }) }
      }
      const home = url.includes("fb-home")
      const teamId = home ? "fb-home" : "fb-away"
      const teamName = home ? "Fallback Home" : "Fallback Away"
      return {
        ok: true,
        json: async () => ({
          results: [0, 1, 2].map((index) => ({
            idEvent: `${teamId}-football-${index}`,
            strTimestamp: `2032-03-0${index + 1}T00:00:00Z`,
            idHomeTeam: teamId,
            idAwayTeam: `fb-opponent-${index}`,
            strHomeTeam: teamName,
            strAwayTeam: `Football Opponent ${index}`,
            intHomeScore: home ? "2" : "1",
            intAwayScore: home ? "0" : "2",
            strSport: "Soccer",
          })),
        }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)

    const forecast = await calculateServerForecast({
      eventId: "sportsdb-football-event",
      sport: "Soccer",
      sportKey: "sportsdb_soccer",
      home: "Fallback Home",
      away: "Fallback Away",
      startTime: "2032-03-20T00:00:00Z",
    })

    expect(forecast.formulaVersion).toBe("AiCarry Statistical Football Model v3")
    expect(Object.keys(forecast.probabilities)).toContain("Draw")
    expect(fetchMock.mock.calls.every(([input]) => !String(input).includes("football.api-sports.io"))).toBe(true)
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
          ? { idTeam: "ne", strTeam: "New England Patriots", strSport: "American Football" }
          : { idTeam: "nyg", strTeam: "New York Giants", strSport: "American Football" }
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

    expect(forecast.formulaVersion).toBe("AiCarry NFL Preseason Model v2")
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes("football.api-sports.io"))).toBe(false)
  })
})
