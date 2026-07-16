import { afterEach, describe, expect, it, vi } from "vitest"
import {
  filterOddsEventsByTeam,
  formatKickoffForTimeZone,
  normalizeDailyFixtures,
  normalizeHeadToHead,
  normalizeTheSportsDbDailyEvents,
  rankDailySlateMatches,
  sportsTools,
  theSportsDbQueryDates,
} from "./sports-tools"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("sports provider normalization", () => {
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

    const execute = sportsTools.getFootballDailySlate.execute
    expect(execute).toBeTypeOf("function")
    const run = execute as unknown as (
      input: { date: string; timezone: string },
      options: { toolCallId: string; messages: []; abortSignal: AbortSignal },
    ) => Promise<{
      totalFixtures: number
      fallback: { used: boolean; coverage: string }
      matches: Array<{ home: { name: string }; away: { name: string } }>
    }>
    const result = await run(
      { date: "2031-08-19", timezone: "Asia/Qyzylorda" },
      { toolCallId: "test-daily-fallback", messages: [], abortSignal: new AbortController().signal },
    )

    expect(result.totalFixtures).toBeGreaterThan(0)
    expect(result.fallback).toMatchObject({ used: true, coverage: "partial" })
    expect(result.matches[0]).toMatchObject({ home: { name: "Alpha FC" }, away: { name: "Beta FC" } })
  })
})
