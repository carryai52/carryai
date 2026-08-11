import { afterEach, describe, expect, it, vi } from "vitest"
import { collectNflPreseasonHistoricalData } from "./nfl-history-provider"

const event = {
  eventId: "patriots-colts-2031",
  sport: "American Football",
  sportKey: "americanfootball_nfl_preseason",
  league: "NFL Preseason",
  home: "New England Patriots",
  away: "Indianapolis Colts",
  startTime: "2031-08-14T00:30:00.000Z",
}

function schedulePayload(): unknown {
  return {
    content: {
      schedule: {
        "20310808": {
          games: [{
            id: "espn-preseason-1",
            date: "2031-08-08T00:00:00Z",
            season: { year: 2031, type: 1, slug: "preseason" },
            status: { type: { completed: true } },
            competitions: [{
              status: { type: { completed: true } },
              competitors: [
                { id: "17", homeAway: "home", score: "24", team: { id: "17", displayName: "New England Patriots" } },
                { id: "11", homeAway: "away", score: "17", team: { id: "11", displayName: "Indianapolis Colts" } },
              ],
            }],
          }],
        },
      },
    },
  }
}

function standingsPayload(): unknown {
  const entry = (id: string, displayName: string, winPercent: number, pointsFor: number, pointsAgainst: number) => ({
    team: { id, displayName },
    stats: [
      { name: "winPercent", value: winPercent },
      { name: "pointsFor", value: pointsFor },
      { name: "pointsAgainst", value: pointsAgainst },
    ],
  })
  return {
    season: { year: 2030 },
    children: [{
      standings: {
        entries: [
          entry("17", "New England Patriots", 0.65, 430, 340),
          entry("11", "Indianapolis Colts", 0.47, 350, 390),
        ],
      },
    }],
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("NFL preseason historical data", () => {
  it("works in production without a TheSportsDB credential by using completed ESPN schedule data", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("THESPORTSDB_API_KEY", "")
    const sportsDb = vi.fn(async () => {
      throw new Error("TheSportsDB must not be required when ESPN data is usable")
    })
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      return new Response(JSON.stringify(url.includes("standings") ? standingsPayload() : schedulePayload()), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })

    const result = await collectNflPreseasonHistoricalData(event, { fetcher, sportsDb })

    expect(result.history).toHaveLength(1)
    expect(result.history[0]).toMatchObject({
      id: "espn-preseason-1",
      homeTeamId: "17",
      awayTeamId: "11",
      homeGoals: 24,
      awayGoals: 17,
      isPreseason: true,
      provider: "ESPN",
    })
    expect(result.home).toEqual({ id: "17", name: "New England Patriots" })
    expect(result.away).toEqual({ id: "11", name: "Indianapolis Colts" })
    expect(result.baselineContext.home?.strengthRating).toBeGreaterThan(result.baselineContext.away?.strengthRating ?? 0)
    expect(result.sources).toContainEqual({ source: "ESPN", detail: "completed NFL schedule and prior-season team performance" })
    expect(sportsDb).not.toHaveBeenCalled()
  })

  it("keeps TheSportsDB as an optional fallback when ESPN is unavailable", async () => {
    const sportsDb = vi.fn(async () => ({
      home: { id: "home", name: event.home },
      away: { id: "away", name: event.away },
      history: [{
        id: "sportsdb-1",
        kickoffAt: "2031-08-01T00:00:00Z",
        homeTeamId: "home",
        awayTeamId: "away",
        homeGoals: 20,
        awayGoals: 17,
        provider: "TheSportsDB",
      }],
      sources: [{ source: "TheSportsDB", detail: "completed team results" }],
    }))
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }))

    const result = await collectNflPreseasonHistoricalData(event, { fetcher, sportsDb })

    expect(result.fixtureProvider).toBe("TheSportsDB")
    expect(result.history).toHaveLength(1)
    expect(sportsDb).toHaveBeenCalledOnce()
  })
})
