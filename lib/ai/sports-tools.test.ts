import { afterEach, describe, expect, it, vi } from "vitest"
import {
  filterOddsEventsByTeam,
  formatKickoffForTimeZone,
  normalizeDailyFixtures,
  normalizeHeadToHead,
  sportsTools,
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
})
