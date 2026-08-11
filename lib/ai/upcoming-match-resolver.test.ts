import { afterEach, describe, expect, it, vi } from "vitest"
import { resolveUpcomingMatch } from "./upcoming-match-resolver"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("resolveUpcomingMatch", () => {
  it("resolves BIG versus Aurora from the CS2 team schedule", async () => {
    vi.stubEnv("PANDASCORE_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/csgo/teams?search[name]=BIG")) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 10, name: "BIG Academy", acronym: "BIG.A" },
            { id: 3249, name: "BIG", acronym: "BIG" },
          ],
        }
      }
      if (url.includes("/csgo/matches/upcoming?filter[opponent_id]=3249")) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 999,
              begin_at: new Date(Date.now() + 3_600_000).toISOString(),
              status: "not_started",
              league: { name: "Esports World Cup" },
              tournament: { name: "Group A" },
              opponents: [
                { opponent: { id: 3249, name: "BIG", acronym: "BIG" } },
                { opponent: { id: 132471, name: "Aurora Gaming", acronym: "AURORA" } },
              ],
            },
            {
              id: 1624080,
              begin_at: startTime,
              status: "not_started",
              league: { name: "Esports World Cup" },
              tournament: { name: "Group A" },
              opponents: [
                { opponent: { id: 3249, name: "BIG", acronym: "BIG" } },
                { opponent: { id: 132471, name: "Aurora Gaming", acronym: "AURORA" } },
              ],
            },
          ],
        }
      }
      if (url.includes("/csgo/matches/upcoming?filter[opponent_id]=10")) {
        return { ok: true, status: 200, json: async () => [] }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await resolveUpcomingMatch({
      teams: ["BIG", "AURORA"],
      sport: "cs2",
      timezone: "Asia/Qyzylorda",
      daysAhead: 30,
      tournamentHint: "Esports World Cup",
      eventIdHint: "1624080",
    })

    expect(result.event).toMatchObject({
      eventId: "1624080",
      sportKey: "esports_cs2",
      home: "BIG",
      away: "Aurora Gaming",
      isUpcoming: true,
    })
    expect(result.toolName).toBe("searchEsportsMatches")
    expect(result.providersAttempted).toEqual(["PandaScore"])
  })

  it("routes Dota 2, LoL and Valorant through their own team schedules", async () => {
    vi.stubEnv("PANDASCORE_KEY", "test-key")
    const future = new Date(Date.now() + 86_400_000).toISOString()
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/teams?search[name]=Alpha")) {
        return { ok: true, status: 200, json: async () => [{ id: 1, name: "Alpha", acronym: "ALP" }] }
      }
      if (url.includes("/matches/upcoming?filter[opponent_id]=1")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: 22,
            begin_at: future,
            status: "not_started",
            league: { name: "Test League" },
            opponents: [
              { opponent: { id: 1, name: "Alpha", acronym: "ALP" } },
              { opponent: { id: 2, name: "Beta", acronym: "BET" } },
            ],
          }],
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    }))

    for (const [sport, expectedKey] of [
      ["dota2", "esports_dota2"],
      ["lol", "esports_lol"],
      ["valorant", "esports_valorant"],
    ] as const) {
      const result = await resolveUpcomingMatch({
        teams: ["Alpha", "Beta"],
        sport,
        timezone: "Asia/Qyzylorda",
        daysAhead: 30,
      })
      expect(result.event).toMatchObject({ sportKey: expectedKey })
    }
  })

  it("routes every registered traditional sport family to its own active schedule", async () => {
    vi.stubEnv("ODDS_API_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    const rows = [
      ["football", "soccer_epl", "Soccer"],
      ["basketball", "basketball_wnba", "Basketball"],
      ["american_football", "americanfootball_nfl", "American Football"],
      ["baseball", "baseball_mlb", "Baseball"],
      ["hockey", "icehockey_nhl", "Ice Hockey"],
      ["tennis", "tennis_atp_us_open", "Tennis"],
      ["cricket", "cricket_ipl", "Cricket"],
      ["rugby", "rugbyunion_six_nations", "Rugby Union"],
      ["volleyball", "volleyball_world_championship", "Volleyball"],
      ["handball", "handball_bundesliga", "Handball"],
      ["mma", "mma_ufc", "MMA"],
      ["boxing", "boxing_world_title", "Boxing"],
      ["aussie_rules", "aussierules_afl", "Aussie Rules"],
      ["lacrosse", "lacrosse_nll", "Lacrosse"],
    ] as const
    const byKey = new Map(rows.map(([sport, key, group]) => [key, { sport, key, group }]))
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/v4/sports/?")) {
        return {
          ok: true,
          status: 200,
          json: async () => rows.map(([, key, group]) => ({ key, title: key, group, active: true, has_outrights: false })),
        }
      }
      const key = [...byKey.keys()].find((candidate) => url.includes(`/${candidate}/events?`))
      if (!key) throw new Error(`Unexpected URL: ${url}`)
      const row = byKey.get(key)!
      return {
        ok: true,
        status: 200,
        json: async () => [{
          id: `${key}-1`,
          commence_time: startTime,
          home_team: `${row.sport} Alpha`,
          away_team: `${row.sport} Beta`,
        }],
      }
    }))

    for (const [sport, key] of rows) {
      const result = await resolveUpcomingMatch({
        teams: [`${sport} Alpha`, `${sport} Beta`],
        sport,
        timezone: "Asia/Qyzylorda",
        daysAhead: 30,
      })
      expect(result.event, sport).toMatchObject({ sportKey: key, isUpcoming: true })
    }
  })

  it("queries only the sport family selected by the classifier", async () => {
    vi.stubEnv("ODDS_API_KEY", "test-key")
    const startTime = new Date(Date.now() + 86_400_000).toISOString()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes("/v4/sports/?")) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { key: "basketball_wnba", title: "WNBA", group: "Basketball", active: true, has_outrights: false },
            { key: "soccer_epl", title: "Premier League", group: "Soccer", active: true, has_outrights: false },
          ],
        }
      }
      if (url.includes("/basketball_wnba/events?")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: "wnba-1",
            commence_time: startTime,
            home_team: "Indiana Fever",
            away_team: "Las Vegas Aces",
          }],
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await resolveUpcomingMatch({
      teams: ["Indiana Fever", "Las Vegas Aces"],
      sport: "basketball",
      timezone: "Asia/Qyzylorda",
      daysAhead: 30,
    })

    expect(result.event).toMatchObject({ eventId: "wnba-1", sportKey: "basketball_wnba" })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/soccer_epl/events?"))).toBe(false)
  })
})
