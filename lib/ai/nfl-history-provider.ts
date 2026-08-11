import type { HistoricalFootballMatch } from "./forecast-engine"
import type { SportModelEvent } from "./sport-forecast-model"
import {
  collectTheSportsDbTeamHistory,
  type TeamHistoricalData,
} from "./team-history-provider"

type UnknownRecord = Record<string, unknown>

const ESPN_SCHEDULE_URL = "https://cdn.espn.com/core/nfl/schedule"
const ESPN_STANDINGS_URL = "https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings"
const ESPN_CACHE_TTL_MS = 45 * 60_000
const ESPN_CACHE_LIMIT = 40
const requestTimeoutMs = Math.min(
  Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000),
  9_000,
)

interface CachedJson {
  expiresAt: number
  value: unknown
}

const responseCache = new Map<string, CachedJson>()
const responseLoads = new Map<string, Promise<unknown | null>>()

export interface NflBaselineTeamContext {
  strengthRating?: number
  previousSeasonEfficiency?: number
}

export interface NflBaselineContext {
  home?: NflBaselineTeamContext
  away?: NflBaselineTeamContext
  source?: string
}

export interface NflPreseasonHistoricalData extends TeamHistoricalData {
  baselineContext: NflBaselineContext
  fixtureProvider?: "TheSportsDB"
}

export interface NflHistoryProviderDependencies {
  fetcher?: typeof fetch
  sportsDb?: typeof collectTheSportsDbTeamHistory
}

interface StandingTeam {
  id: string
  name: string
  strengthRating: number
  previousSeasonEfficiency: number
}

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function records(value: unknown): UnknownRecord[] {
  return Array.isArray(value) ? value.map(asRecord) : []
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  const record = asRecord(value)
  return Object.keys(record).length > 0 ? finiteNumber(record.value) : null
}

function bounded(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}

function pruneResponseCache(now = Date.now()): void {
  for (const [key, cached] of responseCache) {
    if (cached.expiresAt <= now) responseCache.delete(key)
  }
  while (responseCache.size > ESPN_CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value
    if (!oldest) break
    responseCache.delete(oldest)
  }
}

async function fetchJson(url: string, fetcher: typeof fetch, cacheEnabled: boolean): Promise<unknown | null> {
  if (cacheEnabled) {
    pruneResponseCache()
    const cached = responseCache.get(url)
    if (cached && cached.expiresAt > Date.now()) return cached.value
    const running = responseLoads.get(url)
    if (running) return running
  }

  const load = (async () => {
    try {
      const response = await fetcher(url, {
        cache: "no-store",
        headers: {
          accept: "application/json",
          "user-agent": "AiCarry/1.0 (+https://aicarry.online)",
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      })
      if (!response.ok) return null
      return await response.json() as unknown
    } catch {
      return null
    }
  })()

  if (cacheEnabled) responseLoads.set(url, load)
  try {
    const value = await load
    if (cacheEnabled && value !== null) {
      responseCache.set(url, { expiresAt: Date.now() + ESPN_CACHE_TTL_MS, value })
      pruneResponseCache()
    }
    return value
  } finally {
    if (cacheEnabled && responseLoads.get(url) === load) responseLoads.delete(url)
  }
}

function scheduleUrl(season: number, week: number): string {
  const query = new URLSearchParams({ xhr: "1", year: String(season), seasontype: "1", week: String(week) })
  return `${ESPN_SCHEDULE_URL}?${query}`
}

function standingsUrl(season: number): string {
  const query = new URLSearchParams({
    region: "us",
    lang: "en",
    contentorigin: "espn",
    isqualified: "true",
    type: "0",
    level: "3",
    season: String(season),
  })
  return `${ESPN_STANDINGS_URL}?${query}`
}

function scheduleGames(payload: unknown): UnknownRecord[] {
  const schedule = asRecord(asRecord(payload).content)
  const byDate = asRecord(schedule.schedule)
  return Object.values(byDate).flatMap((day) => records(asRecord(day).games))
}

function competitorTeam(competitor: UnknownRecord): { id: string; name: string } | null {
  const team = asRecord(competitor.team)
  const id = String(competitor.id ?? team.id ?? "").trim()
  const name = String(team.displayName ?? team.name ?? "").trim()
  return id && name ? { id, name } : null
}

function historicalMatch(game: UnknownRecord, cutoff: number): HistoricalFootballMatch | null {
  const competition = records(game.competitions)[0]
  if (!competition) return null
  const season = asRecord(game.season)
  const isPreseason = season.type === 1 || normalized(season.slug) === "preseason"
  const completed = asRecord(asRecord(game.status).type).completed === true ||
    asRecord(asRecord(competition.status).type).completed === true
  const kickoffAt = String(game.date ?? competition.date ?? "").trim()
  const kickoff = Date.parse(kickoffAt)
  const competitors = records(competition.competitors)
  const home = competitors.find((candidate) => candidate.homeAway === "home")
  const away = competitors.find((candidate) => candidate.homeAway === "away")
  const homeTeam = home ? competitorTeam(home) : null
  const awayTeam = away ? competitorTeam(away) : null
  const homeScore = home ? finiteNumber(home.score) : null
  const awayScore = away ? finiteNumber(away.score) : null
  const id = String(game.id ?? competition.id ?? "").trim()
  if (
    !id || !isPreseason || !completed || !Number.isFinite(kickoff) || kickoff >= cutoff ||
    !homeTeam || !awayTeam || homeScore === null || awayScore === null
  ) return null
  return {
    id,
    kickoffAt,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    homeTeamName: homeTeam.name,
    awayTeamName: awayTeam.name,
    homeGoals: homeScore,
    awayGoals: awayScore,
    provider: "ESPN",
    status: "finished",
    competition: "NFL Preseason",
    leagueId: "nfl",
    season: finiteNumber(season.year),
    isPreseason: true,
  }
}

function standingEntries(payload: unknown): UnknownRecord[] {
  const found: UnknownRecord[] = []
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    const record = asRecord(value)
    if (Object.keys(asRecord(record.team)).length > 0 && Array.isArray(record.stats)) found.push(record)
    Object.values(record).forEach(visit)
  }
  visit(payload)
  return found
}

function statValue(entry: UnknownRecord, name: string): number | null {
  const stat = records(entry.stats).find((candidate) => candidate.name === name)
  return stat ? finiteNumber(stat.value) : null
}

function standingTeam(payload: unknown, expectedName: string): StandingTeam | null {
  const matches = standingEntries(payload).filter((entry) => (
    normalized(asRecord(entry.team).displayName) === normalized(expectedName)
  ))
  const unique = [...new Map(matches.map((entry) => [String(asRecord(entry.team).id ?? ""), entry])).values()]
    .filter((entry) => String(asRecord(entry.team).id ?? "").trim())
  if (unique.length !== 1) return null
  const entry = unique[0]
  const team = asRecord(entry.team)
  const winPercent = statValue(entry, "winPercent")
  if (winPercent === null || winPercent < 0 || winPercent > 1) return null
  const wins = statValue(entry, "wins") ?? 0
  const losses = statValue(entry, "losses") ?? 0
  const ties = statValue(entry, "ties") ?? 0
  const games = wins + losses + ties > 0 ? wins + losses + ties : 17
  const pointsFor = statValue(entry, "pointsFor")
  const pointsAgainst = statValue(entry, "pointsAgainst")
  const pointDifferentialPerGame = pointsFor === null || pointsAgainst === null
    ? 0
    : (pointsFor - pointsAgainst) / games
  // Previous-season win rate is the primary baseline. Scoring differential
  // only refines it, preventing one outlier game from becoming a large edge.
  const efficiency = bounded((winPercent - 0.5) * 1.4 + (pointDifferentialPerGame / 28) * 0.6, -1, 1)
  return {
    id: String(team.id),
    name: String(team.displayName),
    strengthRating: Math.round(bounded(50 + efficiency * 25, 20, 80) * 10) / 10,
    previousSeasonEfficiency: Math.round(efficiency * 1_000) / 1_000,
  }
}

function teamIdentityFromHistory(
  history: readonly HistoricalFootballMatch[],
  expectedName: string,
): { id: string; name: string } | null {
  const expected = normalized(expectedName)
  const candidates = history.flatMap((match) => [
    { id: match.homeTeamId, name: match.homeTeamName ?? "" },
    { id: match.awayTeamId, name: match.awayTeamName ?? "" },
  ]).filter((team) => normalized(team.name) === expected)
  const unique = [...new Map(candidates.map((team) => [team.id, team])).values()]
  return unique.length === 1 ? unique[0] : null
}

async function collectEspnData(
  event: SportModelEvent,
  fetcher: typeof fetch,
  cacheEnabled: boolean,
): Promise<NflPreseasonHistoricalData | null> {
  const kickoff = Date.parse(event.startTime)
  if (!Number.isFinite(kickoff)) return null
  const season = new Date(kickoff).getUTCFullYear()
  const previousSeason = season - 1
  const urls = [
    standingsUrl(previousSeason),
    ...[1, 2, 3, 4].map((week) => scheduleUrl(season, week)),
    ...[1, 2, 3, 4].map((week) => scheduleUrl(previousSeason, week)),
  ]
  const payloads = await Promise.all(urls.map((url) => fetchJson(url, fetcher, cacheEnabled)))
  const standings = payloads[0]
  const allHistory = [...new Map(payloads.slice(1)
    .flatMap(scheduleGames)
    .map((game) => historicalMatch(game, kickoff))
    .filter((match): match is HistoricalFootballMatch => Boolean(match))
    .map((match) => [match.id, match])).values()]
  const homeStanding = standingTeam(standings, event.home)
  const awayStanding = standingTeam(standings, event.away)
  const home = homeStanding ?? teamIdentityFromHistory(allHistory, event.home)
  const away = awayStanding ?? teamIdentityFromHistory(allHistory, event.away)
  if (!home || !away) return null
  const history = allHistory.filter((match) => (
    match.homeTeamId === home.id || match.awayTeamId === home.id ||
    match.homeTeamId === away.id || match.awayTeamId === away.id
  ))
  if (!homeStanding || !awayStanding) {
    const homeMatches = history.some((match) => match.homeTeamId === home.id || match.awayTeamId === home.id)
    const awayMatches = history.some((match) => match.homeTeamId === away.id || match.awayTeamId === away.id)
    if (!homeMatches || !awayMatches) return null
  }
  return {
    home: { id: home.id, name: home.name },
    away: { id: away.id, name: away.name },
    history,
    baselineContext: {
      ...(homeStanding ? {
        home: {
          strengthRating: homeStanding.strengthRating,
          previousSeasonEfficiency: homeStanding.previousSeasonEfficiency,
        },
      } : {}),
      ...(awayStanding ? {
        away: {
          strengthRating: awayStanding.strengthRating,
          previousSeasonEfficiency: awayStanding.previousSeasonEfficiency,
        },
      } : {}),
      source: "ESPN public NFL data",
    },
    sources: [{ source: "ESPN", detail: "completed NFL schedule and prior-season team performance" }],
  }
}

function sportsDbData(data: TeamHistoricalData): NflPreseasonHistoricalData {
  return {
    ...data,
    baselineContext: { source: "TheSportsDB completed NFL history" },
    fixtureProvider: "TheSportsDB",
  }
}

/**
 * NFL preseason history does not require a paid TheSportsDB credential.
 * ESPN's public, score-only schedule and standings data is the primary
 * structured source; TheSportsDB remains an optional fallback.
 */
export async function collectNflPreseasonHistoricalData(
  event: SportModelEvent,
  dependencies: NflHistoryProviderDependencies = {},
): Promise<NflPreseasonHistoricalData> {
  const startedAt = Date.now()
  const fetcher = dependencies.fetcher ?? fetch
  const espn = await collectEspnData(event, fetcher, dependencies.fetcher === undefined)
  if (espn) {
    console.info("[aicarry:nfl-history]", {
      eventId: event.eventId,
      provider: "ESPN",
      historyMatchCount: espn.history.length,
      collectionMs: Date.now() - startedAt,
    })
    return espn
  }

  const collectSportsDb = dependencies.sportsDb ?? collectTheSportsDbTeamHistory
  try {
    const historical = sportsDbData(await collectSportsDb(event))
    console.info("[aicarry:nfl-history]", {
      eventId: event.eventId,
      provider: "TheSportsDB",
      historyMatchCount: historical.history.length,
      collectionMs: Date.now() - startedAt,
    })
    return historical
  } catch {
    console.warn("[aicarry:nfl-history]", {
      eventId: event.eventId,
      provider: "unavailable",
      historyMatchCount: 0,
      collectionMs: Date.now() - startedAt,
    })
    return {
      home: { id: normalized(event.home) || event.home, name: event.home },
      away: { id: normalized(event.away) || event.away, name: event.away },
      history: [],
      baselineContext: {},
      sources: [],
    }
  }
}
