import { tool } from "ai"
import { z } from "zod"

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
      const res = await fetch(url, { headers })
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
      return { team: { id: team.id, name: team.name, acronym: team.acronym }, recentMatches: recent }
    },
  }),

  searchFootballMatches: tool({
    description:
      "Search football (soccer) matches and standings for major leagues via football-data.org. Use for football queries.",
    inputSchema: z.object({
      teamName: z.string().describe("Football team name, e.g. 'Real Madrid'"),
    }),
    execute: async ({ teamName }) => {
      // football-data.org has no free-text search; fetch upcoming matches across competitions and filter
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.football-data.org/v4/matches`,
          headers: { "X-Auth-Token": key },
        }),
        "FOOTBALL_DATA_KEY",
      )
      const d = data as { matches?: Array<Record<string, unknown>>; error?: string }
      if (d.error) return d
      const q = teamName.toLowerCase()
      const filtered = (d.matches ?? []).filter((m) => {
        const home = ((m.homeTeam as Record<string, unknown>)?.name as string | undefined)?.toLowerCase() ?? ""
        const away = ((m.awayTeam as Record<string, unknown>)?.name as string | undefined)?.toLowerCase() ?? ""
        return home.includes(q) || away.includes(q)
      })
      return filtered.length > 0 ? filtered : { info: "No matches today for this team in tracked competitions" }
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
        )
        if (!res.ok) return { error: `TheSportsDB status ${res.status}` }
        const data = (await res.json()) as { teams?: Array<Record<string, unknown>> | null }
        if (!data.teams) return { info: "Team not found in TheSportsDB" }
        const team = data.teams[0]
        const eventsRes = await fetch(`https://www.thesportsdb.com/api/v1/json/3/eventslast.php?id=${team.idTeam}`)
        const events = eventsRes.ok ? ((await eventsRes.json()) as { results?: unknown }) : null
        return {
          team: { name: team.strTeam, sport: team.strSport, league: team.strLeague },
          recentEvents: events?.results ?? [],
        }
      } catch (e) {
        return { error: e instanceof Error ? e.message : "fetch failed" }
      }
    },
  }),

  getMatchOdds: tool({
    description:
      "Get bookmaker odds for upcoming matches in a sport via The Odds API. Use in 'full' analysis mode to include betting odds.",
    inputSchema: z.object({
      sportKey: z
        .string()
        .describe("Odds API sport key, e.g. 'soccer_epl', 'soccer_uefa_champs_league', 'mma_mixed_martial_arts'"),
    }),
    execute: async ({ sportKey }) => {
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${key}&regions=eu&markets=h2h&oddsFormat=decimal`,
        }),
        "ODDS_API_KEY",
      )
      if (Array.isArray(data)) {
        return data.slice(0, 10).map((ev: Record<string, unknown>) => ({
          home_team: ev.home_team,
          away_team: ev.away_team,
          commence_time: ev.commence_time,
          odds: ((ev.bookmakers as Array<Record<string, unknown>>) ?? []).slice(0, 2),
        }))
      }
      return data
    },
  }),
}
