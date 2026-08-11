import { afterEach, describe, expect, it, vi } from "vitest"
import {
  filterOddsEventsByTeam,
  formatKickoffForTimeZone,
  getFootballDailyScheduleData,
  normalizeDailyFixtures,
  normalizeHeadToHead,
  normalizeTheSportsDbDailyEvents,
  rankDailySlateMatches,
  searchEsportsMatchesData,
  sportsTools,
  theSportsDbQueryDates,
} from "./sports-tools"
import {
  collectEligibleUpcomingEventIds,
  createSportsToolEvidence,
  evidenceAuthorizesUpcomingEvent,
} from "./sports-tool-policy"
import { FIXTURE_IDENTITY_EVIDENCE_SOURCE } from "./forecast-engine"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("sports provider normalization", () => {
  it("does not expose the server forecast calculation as an LLM tool", () => {
    expect("calculateAiCarryForecast" in sportsTools).toBe(false)
  })

  it("keeps the complete date-wide fixture count across leagues", () => {
    const result = normalizeDailyFixtures({
      results: 2,
      response: [
        { fixture: { id: 1, date: "2026-07-13T17:00:00Z", status: { short: "NS" } }, league: { name: "League A", country: "Sweden" }, teams: { home: { id: 10, name: "A" }, away: { id: 11, name: "B" } } },
        { fixture: { id: 2, date: "2026-07-13T19:00:00Z", status: { short: "NS" } }, league: { name: "League B", country: "Brazil" }, teams: { home: { id: 20, name: "C" }, away: { id: 21, name: "D" } } },
      ],
    }, { locale: "ru", timeZone: "Asia/Qyzylorda" })

    expect(result.total).toBe(2)
    expect(result.fixtures).toHaveLength(2)
    expect(result.leagues).toEqual(["League A", "League B"])
    expect(result.fixtures[0].localTime).toBe("22:00")
    expect(result.fixtures[0].status).toBe("NS")
  })

  it("returns no unrelated odds when a team filter has no match", () => {
    expect(filterOddsEventsByTeam([{ home_team: "A", away_team: "B" }], "Missing FC")).toEqual([])
  })

  it("renders odds kickoffs in the user's IANA timezone", () => {
    expect(formatKickoffForTimeZone("2026-07-13T17:00:00Z", "Asia/Qyzylorda")).toEqual({
      date: "2026-07-13",
      time: "22:00",
      dateTime: "2026-07-13 22:00",
      timeZone: "Asia/Qyzylorda",
    })
  })

  it("loads adjacent provider dates and keeps only the requested local day", () => {
    expect(theSportsDbQueryDates("2026-07-14")).toEqual(["2026-07-13", "2026-07-14", "2026-07-15"])
    const matches = normalizeTheSportsDbDailyEvents([
      { idEvent: "after-midnight", dateEvent: "2026-07-13", strTimestamp: "2026-07-13T20:30:00Z", strHomeTeam: "A", strAwayTeam: "B", strStatus: "Not Started" },
      { idEvent: "same-day", dateEvent: "2026-07-14", strTimestamp: "2026-07-14T12:00:00Z", strHomeTeam: "C", strAwayTeam: "D", strStatus: "Not Started" },
      { idEvent: "next-local-day", dateEvent: "2026-07-14", strTimestamp: "2026-07-14T20:30:00Z", strHomeTeam: "E", strAwayTeam: "F", strStatus: "Not Started" },
    ], "2026-07-14", "Asia/Qyzylorda")

    expect(matches.map((match) => match.fixtureId)).toEqual(["after-midnight", "same-day"])
    expect(matches[0]).toMatchObject({ localDate: "2026-07-14", localTime: "01:30" })
  })

  it("keeps the daily tool payload bounded while ranking upcoming priced matches first", () => {
    const result = rankDailySlateMatches(
      [
        { fixtureId: 1, isUpcoming: false, startTime: "2031-08-19T10:00:00Z", market: { bookmakerCount: 20 } },
        { fixtureId: 2, isUpcoming: true, startTime: "2031-08-19T12:00:00Z", market: null },
        { fixtureId: 3, isUpcoming: true, startTime: "2031-08-19T14:00:00Z", market: { bookmakerCount: 12 } },
      ],
      2,
    )

    expect(result.map((match) => match.fixtureId)).toEqual([3, 2])
  })

  it("sorts head-to-head locally and limits without the unsupported provider parameter", () => {
    const matches = normalizeHeadToHead([
      { fixture: { id: 1, date: "2024-01-01T00:00:00Z" } },
      { fixture: { id: 2, date: "2026-01-01T00:00:00Z" } },
    ], 1)
    expect(matches).toHaveLength(1)
    expect(matches[0].id).toBe(2)
  })

  it("keeps live scored fixtures out of completed head-to-head history", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        errors: [],
        response: [
          {
            fixture: { id: 1, date: "2026-07-13T17:00:00Z", status: { short: "2H" } },
            goals: { home: 2, away: 1 },
          },
          {
            fixture: { id: 2, date: "2026-06-01T17:00:00Z", status: { short: "FT" } },
            goals: { home: 1, away: 0 },
          },
        ],
      }),
    })
    vi.stubGlobal("fetch", fetchMock)

    const execute = sportsTools.getFootballHeadToHead.execute
    expect(execute).toBeTypeOf("function")
    const run = execute as unknown as (
      input: { teamId1: number; teamId2: number },
      options: { toolCallId: string; messages: []; abortSignal: AbortSignal },
    ) => Promise<{ matches: Array<{ id: number }> }>
    const result = await run({ teamId1: 10, teamId2: 20 }, {
      toolCallId: "test-h2h",
      messages: [],
      abortSignal: new AbortController().signal,
    })

    expect(fetchMock.mock.calls[0][0]).not.toContain("last=")
    expect(result.matches.map((match) => match.id)).toEqual([2])
  })

  it("uses a date-wide football fallback before claiming that a populated day is empty", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("football.api-sports.io/fixtures")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ errors: [], results: 0, response: [] }),
        }
      }
      if (url.includes("thesportsdb.com") && url.includes("eventsday.php")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            events: [
              {
                idEvent: "fallback-1",
                dateEvent: "2031-08-19",
                strTime: "17:30:00",
                strLeague: "Fallback League",
                strCountry: "Brazil",
                strHomeTeam: "Alpha FC",
                strAwayTeam: "Beta FC",
                strStatus: "Not Started",
              },
            ],
          }),
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await getFootballDailyScheduleData({
      date: "2031-08-19",
      timezone: "Asia/Qyzylorda",
    }) as {
      totalFixtures: number
      fallback: { used: boolean; coverage: string }
      matches: Array<{ eventId: string; sport: string; sportKey: string; home: { name: string }; away: { name: string } }>
    }

    expect(result.totalFixtures).toBeGreaterThan(0)
    expect(result.fallback).toMatchObject({ used: true, coverage: "partial" })
    expect(result.matches[0]).toMatchObject({
      eventId: "fallback-1",
      sport: "Soccer",
      sportKey: "sportsdb_soccer",
      home: { name: "Alpha FC" },
      away: { name: "Beta FC" },
    })
  })

  it("returns an authorizable upcoming event shape from the 30-day cross-sport resolver", async () => {
    vi.stubEnv("ODDS_API_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/v4/sports/?")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{
            key: "basketball_test",
            title: "Test League",
            group: "Basketball",
            active: true,
            has_outrights: false,
          }],
        }
      }
      if (url.includes("/basketball_test/events?")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: "cross-sport-upcoming",
            commence_time: startTime,
            home_team: "Alpha",
            away_team: "Beta",
          }],
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const run = sportsTools.searchUpcomingEvents.execute as unknown as (
      input: { daysAhead: number; timezone: string },
      options: { toolCallId: string; messages: []; abortSignal: AbortSignal },
    ) => Promise<{
      forecastEvidenceSource: string
      events: Array<{ id: string; startTime: string; isUpcoming: boolean }>
    }>
    const output = await run(
      { daysAhead: 30, timezone: "Asia/Qyzylorda" },
      { toolCallId: "test-upcoming-events", messages: [], abortSignal: new AbortController().signal },
    )
    const cachedOutput = await run(
      { daysAhead: 30, timezone: "Asia/Qyzylorda" },
      { toolCallId: "test-upcoming-events-cached", messages: [], abortSignal: new AbortController().signal },
    )
    const evidence = createSportsToolEvidence("searchUpcomingEvents", output)

    expect(output.forecastEvidenceSource).toBe(FIXTURE_IDENTITY_EVIDENCE_SOURCE)
    expect(output.events[0]).toMatchObject({ id: "cross-sport-upcoming", startTime, isUpcoming: true })
    expect(cachedOutput).toEqual(output)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(evidenceAuthorizesUpcomingEvent([evidence], "cross-sport-upcoming")).toBe(true)
  })

  it("finds the exact upcoming BIG versus Aurora match through the team schedule", async () => {
    vi.stubEnv("PANDASCORE_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/csgo/teams?search[name]=BIG")) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 126694, name: "BIG Academy", acronym: "BIG.A" },
            { id: 3249, name: "BIG", acronym: "BIG" },
          ],
        }
      }
      if (url.includes("/csgo/matches/upcoming?filter[opponent_id]=3249")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: 1624080,
            name: "Upper bracket quarterfinal 4: BIG vs AUR",
            status: "not_started",
            begin_at: startTime,
            number_of_games: 1,
            league: { name: "Esports World Cup" },
            tournament: { name: "Group A" },
            opponents: [
              { opponent: { id: 3249, name: "BIG", acronym: "BIG" } },
              { opponent: { id: 131505, name: "Aurora Gaming", acronym: "AUR" } },
            ],
          }],
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const output = await searchEsportsMatchesData({
      teamNames: ["BIG", "AURORA"],
      game: "cs2",
      timezone: "Asia/Qyzylorda",
    })
    const evidence = createSportsToolEvidence("searchEsportsMatches", output.events)

    expect(output.events[0]).toMatchObject({
      id: "1624080",
      eventId: "1624080",
      sport: "Esports",
      sportKey: "esports_cs2",
      bestOf: 1,
      tournament: "Esports World Cup · Group A",
      startTime,
      home: "BIG",
      away: "Aurora Gaming",
      isUpcoming: true,
    })
    expect(output.events[0].forecastEvidenceSource).toBe(FIXTURE_IDENTITY_EVIDENCE_SOURCE)
    expect(collectEligibleUpcomingEventIds(evidence.toolName, evidence.output)).toEqual(new Set(["1624080"]))
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("matches?search[name]"))).toBe(false)
  })

  it("returns an authorizable upcoming event shape from the team football resolver", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/teams?search=")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ errors: [], response: [{ team: { id: 10, name: "Alpha", national: false } }] }),
        }
      }
      if (url.includes("&next=5")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            errors: [],
            response: [{
              fixture: { id: 801, date: startTime, status: { short: "NS" } },
              league: { name: "Test League", round: "Final" },
              teams: { home: { id: 10, name: "Alpha" }, away: { id: 20, name: "Beta" } },
            }],
          }),
        }
      }
      if (url.includes("&last=8")) {
        return { ok: true, status: 200, json: async () => ({ errors: [], response: [] }) }
      }
      throw new Error(`Unexpected URL: ${url}`)
    }))

    const run = sportsTools.searchFootballMatches.execute as unknown as (
      input: { teamName: string; timezone: string },
      options: { toolCallId: string; messages: []; abortSignal: AbortSignal },
    ) => Promise<{
      forecastEvidenceSource: string
      upcomingFixtures: Array<{ id: number; startTime: string; isUpcoming: boolean }>
    }>
    const output = await run(
      { teamName: "Alpha", timezone: "Asia/Qyzylorda" },
      { toolCallId: "test-football-team", messages: [], abortSignal: new AbortController().signal },
    )
    const evidence = createSportsToolEvidence("searchFootballMatches", output)

    expect(output.upcomingFixtures[0]).toMatchObject({ id: 801, startTime, isUpcoming: true })
    expect(output.forecastEvidenceSource).toBe(FIXTURE_IDENTITY_EVIDENCE_SOURCE)
    expect(evidenceAuthorizesUpcomingEvent([evidence], "801")).toBe(true)
  })

  it("returns an authorizable upcoming event shape from the date-wide football resolver", async () => {
    vi.stubEnv("API_SPORTS_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        errors: [],
        response: [{
          fixture: { id: 901, date: startTime, status: { short: "NS" } },
          league: { id: 1, name: "Test League", country: "Test", round: "Final" },
          teams: { home: { id: 10, name: "Alpha" }, away: { id: 20, name: "Beta" } },
        }],
      }),
    }))

    const run = sportsTools.getFootballDailySchedule.execute as unknown as (
      input: { date: string; timezone: string },
      options: { toolCallId: string; messages: []; abortSignal: AbortSignal },
    ) => Promise<{
      forecastEvidenceSource: string
      matches: Array<{ fixtureId: number; startTime: string; isUpcoming: boolean }>
    }>
    const output = await run(
      { date: startTime.slice(0, 10), timezone: "UTC" },
      { toolCallId: "test-football-date", messages: [], abortSignal: new AbortController().signal },
    )
    const evidence = createSportsToolEvidence("getFootballDailySchedule", output)

    expect(output.matches[0]).toMatchObject({ fixtureId: 901, startTime, isUpcoming: true })
    expect(output.forecastEvidenceSource).toBe(FIXTURE_IDENTITY_EVIDENCE_SOURCE)
    expect(evidenceAuthorizesUpcomingEvent([evidence], "901")).toBe(true)
  })
})
