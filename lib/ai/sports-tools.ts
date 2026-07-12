import { tool } from "ai"
import { z } from "zod"
import { summarizeH2HMarket } from "./odds"

const toolTimeoutMs = Math.min(Math.max(Number(process.env.CARRY_TOOL_TIMEOUT_MS) || 10_000, 2_000), 30_000)

function provenance(source: string) {
  return { source, fetchedAt: new Date().toISOString() }
}

function collectKeys(prefix: string): string[] {
  const keys: string[] = []
  const base = process.env[prefix]
  if (base) keys.push(base)
  for (let i = 2; i <= 10; i++) {
    const k = process.env[`${prefix}_${i}`]
    if (k) keys.push(k)
  }
  return keys
}

/** Fetch with automatic API-key rotation on 401/403/429 responses. */
async function fetchWithKeyRotation(
  buildRequest: (key: string) => { url: string; headers?: Record<string, string> },
  keyPrefix: string,
): Promise<unknown> {
  const keys = collectKeys(keyPrefix)
  if (keys.length === 0) return { error: `No ${keyPrefix} configured` }

  let lastStatus = 0
  for (const key of keys) {
    try {
      const { url, headers } = buildRequest(key)
      const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(toolTimeoutMs) })
      if (res.ok) return await res.json()
      lastStatus = res.status
      // rotate only on auth/rate-limit errors; other errors won't be fixed by a new key
      if (![401, 403, 429].includes(res.status)) {
        return { error: `Request failed with status ${res.status}` }
      }
    } catch {
      // network error -> try next key
    }
  }
  return { error: `All keys exhausted (last status ${lastStatus})` }
}

const PANDASCORE_GAMES: Record<string, string> = {
  cs2: "csgo",
  csgo: "csgo",
  dota2: "dota2",
  lol: "lol",
  valorant: "valorant",
}

export const sportsTools = {
  searchEsportsMatches: tool({
    description:
      "Search upcoming and recent esports matches (CS2, Dota 2, LoL, Valorant) for one or two teams via PandaScore. Use this FIRST for any esports query to find the exact match.",
    inputSchema: z.object({
      teamName: z.string().describe("Team name to search for, e.g. 'Natus Vincere'"),
      game: z.enum(["cs2", "csgo", "dota2", "lol", "valorant"]).describe("The esports discipline"),
    }),
    execute: async ({ teamName, game }) => {
      const slug = PANDASCORE_GAMES[game] ?? "csgo"
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.pandascore.co/${slug}/matches?search[name]=${encodeURIComponent(
            teamName,
          )}&sort=-begin_at&per_page=10`,
          headers: { Authorization: `Bearer ${key}` },
        }),
        "PANDASCORE_KEY",
      )
      if (Array.isArray(data)) {
        return data.map((m: Record<string, unknown>) => ({
          ...provenance("PandaScore"),
          name: m.name,
          status: m.status,
          begin_at: m.begin_at,
          league: (m.league as Record<string, unknown>)?.name,
          tournament: (m.tournament as Record<string, unknown>)?.name,
          results: m.results,
          opponents: (m.opponents as Array<{ opponent?: { name?: string; acronym?: string } }> | undefined)?.map(
            (o) => o.opponent?.name,
          ),
        }))
      }
      return data
    },
  }),

  getEsportsTeamStats: tool({
    description:
      "Get an esports team's recent match history and win/loss record via PandaScore. Use to evaluate team form.",
    inputSchema: z.object({
      teamName: z.string().describe("Team name, e.g. 'Astralis'"),
      game: z.enum(["cs2", "csgo", "dota2", "lol", "valorant"]),
    }),
    execute: async ({ teamName, game }) => {
      const slug = PANDASCORE_GAMES[game] ?? "csgo"
      const teams = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.pandascore.co/${slug}/teams?search[name]=${encodeURIComponent(teamName)}&per_page=3`,
          headers: { Authorization: `Bearer ${key}` },
        }),
        "PANDASCORE_KEY",
      )
      if (!Array.isArray(teams) || teams.length === 0) return { error: "Team not found", teams }
      const team = teams[0] as Record<string, unknown>
      const matches = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.pandascore.co/${slug}/matches?filter[opponent_id]=${team.id}&filter[status]=finished&sort=-begin_at&per_page=10`,
          headers: { Authorization: `Bearer ${key}` },
        }),
        "PANDASCORE_KEY",
      )
      const recent = Array.isArray(matches)
        ? matches.map((m: Record<string, unknown>) => ({
            name: m.name,
            begin_at: m.begin_at,
            winner_id: (m.winner as Record<string, unknown>)?.id ?? m.winner_id,
            results: m.results,
          }))
        : matches
      return {
        ...provenance("PandaScore"),
        team: { id: team.id, name: team.name, acronym: team.acronym },
        recentMatches: recent,
      }
    },
  }),

  searchFootballMatches: tool({
    description:
      "Search a football (soccer) team via API-Football: returns the team, its next upcoming fixtures (with tournament and date) and last finished fixtures (recent form). Use FIRST for any football query to identify the exact match.",
    inputSchema: z.object({
      teamName: z.string().describe("Football team or national team name in English, e.g. 'England' or 'Real Madrid'"),
    }),
    execute: async ({ teamName }) => {
      const teams = await fetchWithKeyRotation(
        (key) => ({
          url: `https://v3.football.api-sports.io/teams?search=${encodeURIComponent(teamName)}`,
          headers: { "x-apisports-key": key },
        }),
        "API_SPORTS_KEY",
      )
      const teamsResp = teams as { response?: Array<{ team?: { id?: number; name?: string; national?: boolean } }> }
      const found = teamsResp.response?.[0]?.team
      if (!found?.id) return { error: "Team not found", raw: teams }

      const [next, last] = await Promise.all([
        fetchWithKeyRotation(
          (key) => ({
            url: `https://v3.football.api-sports.io/fixtures?team=${found.id}&next=5`,
            headers: { "x-apisports-key": key },
          }),
          "API_SPORTS_KEY",
        ),
        fetchWithKeyRotation(
          (key) => ({
            url: `https://v3.football.api-sports.io/fixtures?team=${found.id}&last=8`,
            headers: { "x-apisports-key": key },
          }),
          "API_SPORTS_KEY",
        ),
      ])

      const simplify = (data: unknown) => {
        const resp = data as { response?: Array<Record<string, unknown>> }
        return (resp.response ?? []).map((f) => {
          const fixture = f.fixture as Record<string, unknown> | undefined
          const league = f.league as Record<string, unknown> | undefined
          const teamsObj = f.teams as Record<string, { name?: string; winner?: boolean | null }> | undefined
          const goals = f.goals as Record<string, unknown> | undefined
          return {
            id: fixture?.id,
            date: fixture?.date,
            status: (fixture?.status as Record<string, unknown>)?.short,
            tournament: league?.name,
            round: league?.round,
            home: teamsObj?.home?.name,
            away: teamsObj?.away?.name,
            score: goals ? `${goals.home ?? "-"}:${goals.away ?? "-"}` : undefined,
            winner: teamsObj?.home?.winner ? teamsObj?.home?.name : teamsObj?.away?.winner ? teamsObj?.away?.name : null,
          }
        })
      }

      return {
        ...provenance("API-Football"),
        team: { id: found.id, name: found.name, national: found.national },
        upcomingFixtures: simplify(next),
        recentResults: simplify(last),
      }
    },
  }),

  getFootballMatchContext: tool({
    description:
      "Get verified context for an exact football fixture: venue, referee, confirmed lineups, team statistics and reported injuries. Call only after searchFootballMatches returned the fixture id.",
    inputSchema: z.object({
      fixtureId: z.number().int().positive().describe("API-Football fixture id from searchFootballMatches"),
    }),
    execute: async ({ fixtureId }) => {
      const [fixtureData, injuryData] = await Promise.all([
        fetchWithKeyRotation(
          (key) => ({
            url: `https://v3.football.api-sports.io/fixtures?id=${fixtureId}`,
            headers: { "x-apisports-key": key },
          }),
          "API_SPORTS_KEY",
        ),
        fetchWithKeyRotation(
          (key) => ({
            url: `https://v3.football.api-sports.io/injuries?fixture=${fixtureId}`,
            headers: { "x-apisports-key": key },
          }),
          "API_SPORTS_KEY",
        ),
      ])

      const match = (fixtureData as { response?: Array<Record<string, unknown>> }).response?.[0]
      if (!match) return { error: "Fixture context not found", raw: fixtureData }

      const fixture = match.fixture as Record<string, unknown> | undefined
      const venue = fixture?.venue as Record<string, unknown> | undefined
      const lineups = (match.lineups as Array<Record<string, unknown>> | undefined) ?? []
      const statistics = (match.statistics as Array<Record<string, unknown>> | undefined) ?? []
      const injuries = (injuryData as { response?: Array<Record<string, unknown>> }).response ?? []

      return {
        ...provenance("API-Football"),
        fixtureId,
        venue: { name: venue?.name, city: venue?.city },
        referee: fixture?.referee,
        lineups: lineups.map((lineup) => ({
          team: (lineup.team as Record<string, unknown> | undefined)?.name,
          formation: lineup.formation,
          confirmedStartXI: ((lineup.startXI as Array<Record<string, unknown>> | undefined) ?? []).map(
            (entry) => (entry.player as Record<string, unknown> | undefined)?.name,
          ),
        })),
        statistics: statistics.map((teamStats) => ({
          team: (teamStats.team as Record<string, unknown> | undefined)?.name,
          values: ((teamStats.statistics as Array<Record<string, unknown>> | undefined) ?? []).map((stat) => ({
            type: stat.type,
            value: stat.value,
          })),
        })),
        reportedInjuries: injuries.map((entry) => ({
          team: (entry.team as Record<string, unknown> | undefined)?.name,
          player: (entry.player as Record<string, unknown> | undefined)?.name,
          type: (entry.player as Record<string, unknown> | undefined)?.type,
          reason: (entry.player as Record<string, unknown> | undefined)?.reason,
        })),
      }
    },
  }),

  getFootballHeadToHead: tool({
    description:
      "Get head-to-head history between two football teams via API-Football. Call searchFootballMatches first for both teams to get their IDs.",
    inputSchema: z.object({
      teamId1: z.number().describe("API-Football id of the first team"),
      teamId2: z.number().describe("API-Football id of the second team"),
    }),
    execute: async ({ teamId1, teamId2 }) => {
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://v3.football.api-sports.io/fixtures/headtohead?h2h=${teamId1}-${teamId2}&last=10`,
          headers: { "x-apisports-key": key },
        }),
        "API_SPORTS_KEY",
      )
      const resp = data as { response?: Array<Record<string, unknown>> }
      if (!resp.response) return data
      return {
        ...provenance("API-Football"),
        matches: resp.response.map((f) => {
          const fixture = f.fixture as Record<string, unknown> | undefined
          const league = f.league as Record<string, unknown> | undefined
          const teamsObj = f.teams as Record<string, { name?: string; winner?: boolean | null }> | undefined
          const goals = f.goals as Record<string, unknown> | undefined
          return {
            id: fixture?.id,
            date: fixture?.date,
            tournament: league?.name,
            home: teamsObj?.home?.name,
            away: teamsObj?.away?.name,
            score: goals ? `${goals.home ?? "-"}:${goals.away ?? "-"}` : undefined,
          }
        }),
      }
    },
  }),

  searchAnyTeam: tool({
    description:
      "Universal fallback: search any sports team (any discipline) and its recent/upcoming events via TheSportsDB. Use when other tools return nothing.",
    inputSchema: z.object({
      teamName: z.string().describe("Any team name"),
    }),
    execute: async ({ teamName }) => {
      try {
        const res = await fetch(
          `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${encodeURIComponent(teamName)}`,
          { cache: "no-store", signal: AbortSignal.timeout(toolTimeoutMs) },
        )
        if (!res.ok) return { error: `TheSportsDB status ${res.status}` }
        const data = (await res.json()) as { teams?: Array<Record<string, unknown>> | null }
        if (!data.teams) return { info: "Team not found in TheSportsDB" }
        const team = data.teams[0]
        const eventsRes = await fetch(`https://www.thesportsdb.com/api/v1/json/3/eventslast.php?id=${team.idTeam}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(toolTimeoutMs),
        })
        const events = eventsRes.ok ? ((await eventsRes.json()) as { results?: unknown }) : null
        return {
          ...provenance("TheSportsDB"),
          team: { name: team.strTeam, sport: team.strSport, league: team.strLeague },
          recentEvents: events?.results ?? [],
        }
      } catch (e) {
        return { error: e instanceof Error ? e.message : "fetch failed" }
      }
    },
  }),

  listOddsSports: tool({
    description:
      "List all currently active sport keys on The Odds API (e.g. soccer leagues, esports, mma). Call this FIRST if you are not sure which sportKey to use for getMatchOdds.",
    inputSchema: z.object({}),
    execute: async () => {
      const data = await fetchWithKeyRotation(
        (key) => ({ url: `https://api.the-odds-api.com/v4/sports/?apiKey=${key}` }),
        "ODDS_API_KEY",
      )
      if (Array.isArray(data)) {
        return data.map((s: Record<string, unknown>) => ({ key: s.key, title: s.title, group: s.group }))
      }
      return data
    },
  }),

  getMatchOdds: tool({
    description:
      "Get bookmaker odds for upcoming matches in a sport via The Odds API, optionally filtered by team name. Common keys: 'soccer_uefa_european_championship', 'soccer_fifa_world_cup', 'soccer_epl', 'soccer_uefa_champs_league', 'mma_mixed_martial_arts'. If the key returns an error or no match, call listOddsSports to find the right key and retry.",
    inputSchema: z.object({
      sportKey: z.string().describe("Odds API sport key"),
      teamFilter: z.string().optional().describe("Optional team name to filter events, e.g. 'England'"),
    }),
    execute: async ({ sportKey, teamFilter }) => {
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${key}&regions=eu&markets=h2h&oddsFormat=decimal`,
        }),
        "ODDS_API_KEY",
      )
      if (Array.isArray(data)) {
        let events = data as Array<Record<string, unknown>>
        if (teamFilter) {
          const q = teamFilter.toLowerCase()
          const filtered = events.filter(
            (ev) =>
              String(ev.home_team ?? "").toLowerCase().includes(q) ||
              String(ev.away_team ?? "").toLowerCase().includes(q),
          )
          if (filtered.length > 0) events = filtered
        }
        return events.slice(0, 10).map((ev) => {
          const bookmakers = (ev.bookmakers as Array<Record<string, unknown>>) ?? []
          return {
            ...provenance("The Odds API"),
            home_team: ev.home_team,
            away_team: ev.away_team,
            commence_time: ev.commence_time,
            marketConsensus: summarizeH2HMarket(bookmakers),
            sampleBookmakers: bookmakers.slice(0, 2),
          }
        })
      }
      return data
    },
  }),
}
