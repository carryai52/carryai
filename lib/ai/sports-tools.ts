import { tool } from "ai"
import { z } from "zod"
import { summarizeH2HMarket } from "./odds"
import { formatEventTime, isValidIanaTimeZone } from "../localization"
import { FIXTURE_IDENTITY_EVIDENCE_SOURCE } from "./forecast-engine"
import { getTheSportsDbTeamSnapshot, theSportsDbV1Url } from "./the-sports-db"
import { normalizeEsportsBestOf } from "./esports-follow-up"
import { formatOddsApiTimestamp, normalizeUpcomingEvents, type UpcomingSport } from "./upcoming-events"
import { sportRegistry, type SportProfileId } from "./sport-profiles"

const toolTimeoutMs = Math.min(Math.max(Number(process.env.CARRY_TOOL_TIMEOUT_MS) || 10_000, 2_000), 30_000)
const dailyOddsPageLimit = Math.min(Math.max(Number(process.env.CARRY_DAILY_ODDS_PAGE_LIMIT) || 12, 1), 30)
const dailySlateMatchLimit = Math.min(Math.max(Number(process.env.CARRY_DAILY_SLATE_MATCH_LIMIT) || 40, 10), 100)
const dailySlateCacheMs = Math.min(
  Math.max(Number(process.env.CARRY_DAILY_SLATE_CACHE_MS) || 5 * 60_000, 30_000),
  15 * 60_000,
)
const dailySlateCache = new Map<string, { expiresAt: number; value: UnknownRecord }>()

function provenance(source: string) {
  return { source, fetchedAt: new Date().toISOString() }
}

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as UnknownRecord) : {}
}

function apiFootballError(data: unknown, context: string): string | null {
  const payload = asRecord(data)
  if (typeof payload.error === "string") return `${context}: ${payload.error}`

  const errors = payload.errors
  if (Array.isArray(errors)) {
    return errors.length > 0 ? `${context}: ${errors.map(String).join("; ")}` : null
  }
  if (errors && typeof errors === "object") {
    const details = Object.entries(errors as UnknownRecord)
      .flatMap(([key, value]) => {
        const messages = Array.isArray(value) ? value.map(String) : [String(value)]
        return messages.filter(Boolean).map((message) => `${key}: ${message}`)
      })
      .join("; ")
    return details ? `${context}: ${details}` : null
  }
  return null
}

function apiFootballResponse(data: unknown): UnknownRecord[] {
  const response = asRecord(data).response
  return Array.isArray(response) ? (response as UnknownRecord[]) : []
}

function normalizedSearchText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

export function filterOddsEventsByTeam<T extends UnknownRecord>(events: T[], teamFilter?: string): T[] {
  if (!teamFilter?.trim()) return events
  const query = normalizedSearchText(teamFilter)
  if (!query) return []
  return events.filter((event) => {
    const home = normalizedSearchText(event.home_team)
    const away = normalizedSearchText(event.away_team)
    return (
      (Boolean(home) && (home.includes(query) || query.includes(home))) ||
      (Boolean(away) && (away.includes(query) || query.includes(away)))
    )
  })
}

export interface DailyFixture {
  id: number | null
  date: string | null
  localTime: string | null
  status: string | null
  leagueId: number | null
  tournament: string | null
  country: string | null
  round: string | null
  home: { id: number | null; name: string | null }
  away: { id: number | null; name: string | null }
}

export interface FootballDailyScheduleInput {
  date: string
  timezone: string
}

export function normalizeDailyFixtures(
  data: unknown,
  context: { locale?: string; timeZone: string },
): { total: number; leagueCount: number; leagues: string[]; fixtures: DailyFixture[] } {
  const fixtures = apiFootballResponse(data).map((entry): DailyFixture => {
    const fixture = asRecord(entry.fixture)
    const league = asRecord(entry.league)
    const teams = asRecord(entry.teams)
    const home = asRecord(teams.home)
    const away = asRecord(teams.away)
    const status = asRecord(fixture.status)
    const date = typeof fixture.date === "string" ? fixture.date : null
    const localTime = date ? formatEventTime(date, context)?.localTime ?? null : null

    return {
      id: typeof fixture.id === "number" ? fixture.id : null,
      date,
      localTime,
      status: typeof status.short === "string" ? status.short : null,
      leagueId: typeof league.id === "number" ? league.id : null,
      tournament: typeof league.name === "string" ? league.name : null,
      country: typeof league.country === "string" ? league.country : null,
      round: typeof league.round === "string" ? league.round : null,
      home: {
        id: typeof home.id === "number" ? home.id : null,
        name: typeof home.name === "string" ? home.name : null,
      },
      away: {
        id: typeof away.id === "number" ? away.id : null,
        name: typeof away.name === "string" ? away.name : null,
      },
    }
  })

  return {
    total: fixtures.length,
    leagueCount: new Set(
      fixtures.map((fixture) =>
        fixture.leagueId !== null ? `id:${fixture.leagueId}` : `${fixture.country ?? ""}:${fixture.tournament ?? ""}`,
      ),
    ).size,
    leagues: [...new Set(fixtures.map((fixture) => fixture.tournament).filter((name): name is string => Boolean(name)))],
    fixtures,
  }
}

export function normalizeHeadToHead(matches: UnknownRecord[], limit = 10) {
  return matches
    .map((entry) => {
      const fixture = asRecord(entry.fixture)
      const league = asRecord(entry.league)
      const teams = asRecord(entry.teams)
      const home = asRecord(teams.home)
      const away = asRecord(teams.away)
      const goals = asRecord(entry.goals)
      const date = typeof fixture.date === "string" ? fixture.date : null
      return {
        id: typeof fixture.id === "number" ? fixture.id : null,
        date,
        tournament: typeof league.name === "string" ? league.name : null,
        home: typeof home.name === "string" ? home.name : null,
        away: typeof away.name === "string" ? away.name : null,
        score:
          Object.keys(goals).length > 0
            ? `${typeof goals.home === "number" ? goals.home : "-"}:${typeof goals.away === "number" ? goals.away : "-"}`
            : undefined,
      }
    })
    .sort((left, right) => {
      const leftTime = left.date ? Date.parse(left.date) : 0
      const rightTime = right.date ? Date.parse(right.date) : 0
      return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
    })
    .slice(0, Math.max(0, limit))
}

export function rankDailySlateMatches<T extends UnknownRecord>(matches: T[], limit = dailySlateMatchLimit): T[] {
  const boundedLimit = Math.max(0, Math.floor(limit))
  return [...matches]
    .sort((left, right) => {
      const upcomingDifference = Number(Boolean(right.isUpcoming)) - Number(Boolean(left.isUpcoming))
      if (upcomingDifference !== 0) return upcomingDifference
      const leftCount = Number(asRecord(left.market).bookmakerCount) || 0
      const rightCount = Number(asRecord(right.market).bookmakerCount) || 0
      if (rightCount !== leftCount) return rightCount - leftCount
      const leftTime = Date.parse(String(left.startTime ?? ""))
      const rightTime = Date.parse(String(right.startTime ?? ""))
      return (Number.isFinite(leftTime) ? leftTime : Number.MAX_SAFE_INTEGER) -
        (Number.isFinite(rightTime) ? rightTime : Number.MAX_SAFE_INTEGER)
    })
    .slice(0, boundedLimit)
}

function serverConfirmedDailyFootballMatch(fixture: DailyFixture) {
  const startsAt = fixture.date ? Date.parse(fixture.date) : Number.NaN
  const isUpcoming =
    ["NS", "TBD"].includes(fixture.status ?? "") &&
    Number.isFinite(startsAt) &&
    startsAt > Date.now()

  return {
    // These fields come only from the server-confirmed API-Football fixture.
    // The route can therefore freeze a daily-match forecast before LLM
    // generation instead of asking the model to select and calculate it.
    eventId: fixture.id === null ? null : String(fixture.id),
    sport: "Soccer",
    sportKey: "soccer_api_football",
    fixtureId: fixture.id,
    startTime: fixture.date,
    localTime: fixture.localTime,
    status: fixture.status,
    isUpcoming,
    leagueId: fixture.leagueId,
    tournament: fixture.tournament,
    country: fixture.country,
    round: fixture.round,
    home: fixture.home,
    away: fixture.away,
  }
}

function serverConfirmedFallbackDailyFootballMatch(fixture: UnknownRecord): UnknownRecord {
  const rawId = fixture.fixtureId ?? fixture.eventId ?? fixture.id
  const eventId = typeof rawId === "string"
    ? rawId.trim()
    : typeof rawId === "number" && Number.isFinite(rawId)
      ? String(rawId)
      : ""
  const startsAt = Date.parse(String(fixture.startTime ?? ""))
  const isUpcoming = fixture.isUpcoming === true && Number.isFinite(startsAt) && startsAt > Date.now()

  return {
    ...fixture,
    eventId: eventId || null,
    sport: "Soccer",
    // This is an internal server-side provider key, deliberately not an
    // API-Football soccer_ key: the fallback event is confirmed by
    // TheSportsDB and uses the football-specific model with TheSportsDB
    // history instead of pretending another sport is a generic team match.
    sportKey: "sportsdb_soccer",
    isUpcoming,
  }
}

function isCompletedFootballFixture(entry: UnknownRecord): boolean {
  const fixture = asRecord(entry.fixture)
  const status = asRecord(fixture.status)
  return ["FT", "AET", "PEN", "AWD", "WO"].includes(String(status.short ?? ""))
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
  options: { deadline?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<unknown> {
  const keys = collectKeys(keyPrefix)
  if (keys.length === 0) return { error: `No ${keyPrefix} configured` }

  let lastStatus = 0
  for (const key of keys) {
    if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("Aborted", "AbortError")
    const remainingMs = options.deadline ? options.deadline - Date.now() : Number.POSITIVE_INFINITY
    if (remainingMs <= 0) return { error: `${keyPrefix} request deadline exceeded` }
    try {
      const { url, headers } = buildRequest(key)
      const timeoutMs = Math.max(1, Math.min(toolTimeoutMs, options.timeoutMs ?? toolTimeoutMs, remainingMs))
      const res = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.any([
          ...(options.signal ? [options.signal] : []),
          AbortSignal.timeout(timeoutMs),
        ]),
      })
      if (res.ok) return await res.json()
      lastStatus = res.status
      // rotate only on auth/rate-limit errors; other errors won't be fixed by a new key
      if (![401, 403, 429].includes(res.status)) {
        return { error: `Request failed with status ${res.status}` }
      }
    } catch (error) {
      if (options.signal?.aborted) throw options.signal.reason ?? error
      // network error -> try next key
    }
  }
  return { error: `All keys exhausted (last status ${lastStatus})` }
}

const ACTIVE_SPORTS_CACHE_MS = 10 * 60 * 1000
let activeOddsSportsCache: { expiresAt: number; sports: UpcomingSport[] } | null = null
let activeOddsSportsLoad: Promise<UpcomingSport[]> | null = null
const UPCOMING_SEARCH_CACHE_MS = 60_000
const upcomingSearchCache = new Map<string, { expiresAt: number; value: UnknownRecord }>()
const upcomingSearchLoads = new Map<string, Promise<UnknownRecord>>()
export interface UpcomingEventsSearchInput {
  teamFilter?: string
  sportKey?: string
  /** Limits discovery to the family selected by the server classifier. */
  sportProfileIds?: readonly SportProfileId[]
  /** Event discovery may include profiles whose forecast model is not featured yet. */
  includeUnfeatured?: boolean
  daysAhead: number
  timezone: string
  signal?: AbortSignal
}

async function loadActiveOddsSports(deadline: number, signal?: AbortSignal): Promise<UpcomingSport[]> {
  if (activeOddsSportsCache && activeOddsSportsCache.expiresAt > Date.now()) return activeOddsSportsCache.sports
  if (!signal && activeOddsSportsLoad) return activeOddsSportsLoad

  const load = (async () => {
    const payload = await fetchWithKeyRotation(
      (key) => ({ url: `https://api.the-odds-api.com/v4/sports/?apiKey=${key}` }),
      "ODDS_API_KEY",
      { deadline, signal },
    )
    if (!Array.isArray(payload)) return []
    const sports = payload.flatMap((value): UpcomingSport[] => {
      const item = asRecord(value)
      return item.active === true && item.has_outrights !== true && typeof item.key === "string"
        ? [{ key: item.key, title: String(item.title ?? item.key), group: String(item.group ?? item.title ?? item.key) }]
        : []
    })
    activeOddsSportsCache = { expiresAt: Date.now() + ACTIVE_SPORTS_CACHE_MS, sports }
    return sports
  })()
  if (!signal) activeOddsSportsLoad = load

  try {
    return await load
  } finally {
    if (!signal) activeOddsSportsLoad = null
  }
}

/**
 * Shared server-side resolver used both by the model tool and by the featured
 * match fast path. Keeping one implementation prevents the homepage from
 * suggesting an event that the analysis route then has to rediscover blindly.
 */
export async function searchUpcomingEventsData({
  teamFilter,
  sportKey,
  sportProfileIds,
  includeUnfeatured = false,
  daysAhead,
  timezone,
  signal,
}: UpcomingEventsSearchInput): Promise<UnknownRecord> {
  const allowedProfiles = [...new Set(sportProfileIds ?? [])].sort()
  const cacheKey = [
    teamFilter?.trim().toLocaleLowerCase("en") ?? "",
    sportKey ?? "",
    allowedProfiles.join(","),
    includeUnfeatured ? "all" : "featured",
    String(daysAhead),
    timezone,
  ].join("|")
  const cached = upcomingSearchCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const existingLoad = signal ? undefined : upcomingSearchLoads.get(cacheKey)
  if (existingLoad) return existingLoad

  const load = (async (): Promise<UnknownRecord> => {
    const deadline = Date.now() + 15_000
    const activeSports = (await loadActiveOddsSports(deadline, signal))
      .filter((sport) => {
        if (sportKey && sport.key !== sportKey) return false
        const profile = sportRegistry.resolveOrNull({
          sport: sport.group,
          sportKey: sport.key,
          tournament: sport.title,
        })
        if (!profile) return includeUnfeatured && allowedProfiles.length === 0
        if (!includeUnfeatured && !profile.featured) return false
        return allowedProfiles.length === 0 || allowedProfiles.includes(profile.id)
      })
      .slice(0, 80)

    if (activeSports.length === 0) {
      return { error: sportKey ? "Active sport key not found" : "No active sports found" }
    }

    const now = new Date()
    const end = new Date(now.getTime() + daysAhead * 86_400_000)
    const commenceTimeFrom = formatOddsApiTimestamp(now)
    const commenceTimeTo = formatOddsApiTimestamp(end)
    const pages: Array<{ sport: UpcomingSport; data: unknown }> = []
    const batchSize = 20
    for (let offset = 0; offset < activeSports.length && Date.now() < deadline; offset += batchSize) {
      pages.push(...await Promise.all(activeSports.slice(offset, offset + batchSize).map(async (sport) => ({
        sport,
        data: await fetchWithKeyRotation(
          (key) => ({
            url: "https://api.the-odds-api.com/v4/sports/" + encodeURIComponent(sport.key)
              + "/events?apiKey=" + key
              + "&dateFormat=iso&commenceTimeFrom=" + encodeURIComponent(commenceTimeFrom)
              + "&commenceTimeTo=" + encodeURIComponent(commenceTimeTo),
          }),
          "ODDS_API_KEY",
          { deadline, signal },
        ),
      }))))
    }

    const failedSports = pages.filter(({ data }) => !Array.isArray(data)).map(({ sport }) => sport.key)
    const allEvents = pages.flatMap(({ sport, data }) =>
      normalizeUpcomingEvents(data, sport, { now, daysAhead, teamFilter }))
    const events = allEvents.slice(0, 160).map((event) => ({
      ...event,
      eventId: event.id,
      localStart: formatKickoffForTimeZone(event.startTime, timezone),
      isUpcoming: true,
    }))
    return {
      ...provenance("The Odds API"),
      forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
      window: { from: now.toISOString(), to: end.toISOString(), daysAhead },
      coverage: {
        sportsAvailable: activeSports.length,
        sportsQueried: pages.length,
        sportsFailed: failedSports.length,
        failedSports,
        deadlineReached: pages.length < activeSports.length,
        totalEvents: allEvents.length,
        returnedEvents: events.length,
        truncated: events.length < allEvents.length,
      },
      events,
    }
  })()
  if (!signal) upcomingSearchLoads.set(cacheKey, load)
  try {
    const value = await load
    if (upcomingSearchCache.size >= 100) {
      for (const [key, entry] of upcomingSearchCache) {
        if (entry.expiresAt <= Date.now()) upcomingSearchCache.delete(key)
      }
      if (upcomingSearchCache.size >= 100) {
        upcomingSearchCache.delete(upcomingSearchCache.keys().next().value as string)
      }
    }
    upcomingSearchCache.set(cacheKey, { expiresAt: Date.now() + UPCOMING_SEARCH_CACHE_MS, value })
    return value
  } finally {
    if (!signal) upcomingSearchLoads.delete(cacheKey)
  }
}
const PANDASCORE_GAMES: Record<string, string> = {
  cs2: "csgo",
  csgo: "csgo",
  dota2: "dota2",
  lol: "lol",
  valorant: "valorant",
}

export type EsportsGame = "cs2" | "csgo" | "dota2" | "lol" | "valorant"

export interface EsportsMatchesSearchInput {
  teamNames: readonly [string, string] | readonly [string]
  game: EsportsGame
  timezone: string
  signal?: AbortSignal
}

function normalizedEsportsName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function esportsParticipantMatches(
  participant: { name?: unknown; acronym?: unknown },
  requestedName: string,
): boolean {
  const requested = normalizedEsportsName(requestedName)
  const name = normalizedEsportsName(participant.name)
  const acronym = normalizedEsportsName(participant.acronym)
  if (!requested || (!name && !acronym)) return false
  return name === requested || acronym === requested || name.startsWith(`${requested} `)
}

function pandaTeamRank(team: Record<string, unknown>, requestedName: string): number {
  const requested = normalizedEsportsName(requestedName)
  const name = normalizedEsportsName(team.name)
  const acronym = normalizedEsportsName(team.acronym)
  if (name === requested) return 0
  if (acronym === requested) return 1
  if (name.startsWith(`${requested} `)) return 2
  if (name.includes(requested)) return 3
  return 10
}

function esportsSportKey(game: EsportsGame): string {
  if (game === "cs2" || game === "csgo") return "esports_cs2"
  return `esports_${game}`
}

/** Resolve a canonical upcoming fixture through a team id, never match-title search. */
export async function searchEsportsMatchesData({
  teamNames,
  game,
  timezone,
  signal,
}: EsportsMatchesSearchInput): Promise<UnknownRecord & { events: UnknownRecord[] }> {
  const requestedTeams = teamNames.map((team) => team.trim()).filter(Boolean)
  if (requestedTeams.length === 0) return { error: "Team name is required", events: [] }
  const slug = PANDASCORE_GAMES[game] ?? "csgo"
  const deadline = Date.now() + 8_000
  const teams = await fetchWithKeyRotation(
    (key) => ({
      url: `https://api.pandascore.co/${slug}/teams?search[name]=${encodeURIComponent(requestedTeams[0])}&per_page=20`,
      headers: { Authorization: `Bearer ${key}` },
    }),
    "PANDASCORE_KEY",
    { deadline, signal },
  )
  if (!Array.isArray(teams)) return { error: "PandaScore team search unavailable", events: [] }

  const candidates = teams
    .filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    .map((team) => ({ team, rank: pandaTeamRank(team, requestedTeams[0]) }))
    .filter(({ rank }) => rank < 10)
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 3)
  if (candidates.length === 0) return { ...provenance("PandaScore"), events: [] }

  const pages = await Promise.all(candidates.map(async ({ team }) => {
    const teamId = typeof team.id === "number" || typeof team.id === "string" ? String(team.id) : ""
    if (!teamId) return []
    const matches = await fetchWithKeyRotation(
      (key) => ({
        url: `https://api.pandascore.co/${slug}/matches/upcoming?filter[opponent_id]=${encodeURIComponent(teamId)}&sort=begin_at&per_page=50`,
        headers: { Authorization: `Bearer ${key}` },
      }),
      "PANDASCORE_KEY",
      { deadline, signal },
    )
    return Array.isArray(matches) ? matches : []
  }))

  const seen = new Set<string>()
  const events = pages.flatMap((page) => page.flatMap((value): UnknownRecord[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return []
    const match = value as Record<string, unknown>
    const id = typeof match.id === "number" || typeof match.id === "string" ? String(match.id) : ""
    if (!id || seen.has(id)) return []
    const startTime = typeof match.begin_at === "string" ? match.begin_at : ""
    const startsAt = Date.parse(startTime)
    if (!Number.isFinite(startsAt) || startsAt <= Date.now()) return []
    const status = String(match.status ?? "").toLocaleLowerCase("en")
    if (!["not_started", "not started", "scheduled", "pending"].includes(status)) return []
    const opponents = Array.isArray(match.opponents)
      ? match.opponents.flatMap((entry): Array<{ id?: unknown; name?: unknown; acronym?: unknown; image_url?: unknown }> => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return []
          const opponent = (entry as Record<string, unknown>).opponent
          return opponent && typeof opponent === "object" && !Array.isArray(opponent)
            ? [opponent as { id?: unknown; name?: unknown; acronym?: unknown; image_url?: unknown }]
            : []
        })
      : []
    if (opponents.length !== 2) return []
    if (!requestedTeams.every((requested) => opponents.some((opponent) => esportsParticipantMatches(opponent, requested)))) return []
    const home = String(opponents[0].name ?? "").trim()
    const away = String(opponents[1].name ?? "").trim()
    if (!home || !away || home === away) return []
    const league = match.league && typeof match.league === "object" && !Array.isArray(match.league)
      ? String((match.league as Record<string, unknown>).name ?? "").trim()
      : ""
    const tournament = match.tournament && typeof match.tournament === "object" && !Array.isArray(match.tournament)
      ? String((match.tournament as Record<string, unknown>).name ?? "").trim()
      : ""
    const bestOf = normalizeEsportsBestOf(match.number_of_games)
    seen.add(id)
    return [{
      ...provenance("PandaScore"),
      forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
      id,
      eventId: id,
      sport: "Esports",
      sportKey: esportsSportKey(game),
      tournament: [league, tournament].filter((part, index, all) => part && all.indexOf(part) === index).join(" · ") || game.toUpperCase(),
      ...(bestOf ? { bestOf } : {}),
      startTime: new Date(startsAt).toISOString(),
      localStart: formatKickoffForTimeZone(startTime, timezone),
      home,
      away,
      ...(typeof opponents[0].image_url === "string" && /^https:\/\//u.test(opponents[0].image_url)
        ? { homeLogo: opponents[0].image_url }
        : {}),
      ...(typeof opponents[1].image_url === "string" && /^https:\/\//u.test(opponents[1].image_url)
        ? { awayLogo: opponents[1].image_url }
        : {}),
      participants: opponents.map((opponent) => ({
        id: opponent.id,
        name: String(opponent.name ?? "").trim(),
        acronym: String(opponent.acronym ?? "").trim(),
        ...(typeof opponent.image_url === "string" && /^https:\/\//u.test(opponent.image_url) ? { logo: opponent.image_url } : {}),
      })),
      isUpcoming: true,
    }]
  })).sort((left, right) => Date.parse(String(left.startTime)) - Date.parse(String(right.startTime)))

  return {
    ...provenance("PandaScore"),
    forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
    events,
  }
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`)
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
  }, "Invalid calendar date")

const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isValidIanaTimeZone, "Invalid IANA timezone")

export function formatKickoffForTimeZone(value: unknown, timeZone: string) {
  const formatted = formatEventTime(value, { timeZone })
  if (!formatted) return null
  return {
    date: formatted.localDate,
    time: formatted.localTime,
    dateTime: `${formatted.localDate} ${formatted.localTime}`,
    timeZone: formatted.timeZone,
  }
}

type FootballOutcome = "home" | "draw" | "away"

function summarizeApiFootballWinner(bookmakersValue: unknown) {
  if (!Array.isArray(bookmakersValue)) return null

  const samples: Array<Record<FootballOutcome, number>> = []
  const overrounds: number[] = []
  const bestOdds: Record<FootballOutcome, number> = { home: 0, draw: 0, away: 0 }

  for (const bookmakerValue of bookmakersValue) {
    const bookmaker = asRecord(bookmakerValue)
    const bets = Array.isArray(bookmaker.bets) ? bookmaker.bets : []
    const matchWinner = bets.map(asRecord).find((bet) => bet.id === 1 || bet.name === "Match Winner")
    const values = Array.isArray(matchWinner?.values) ? matchWinner.values : []
    const prices: Partial<Record<FootballOutcome, number>> = {}

    for (const outcomeValue of values) {
      const outcome = asRecord(outcomeValue)
      const label = String(outcome.value ?? "").toLocaleLowerCase("en") as FootballOutcome
      if (!(["home", "draw", "away"] as string[]).includes(label)) continue
      const price = Number(outcome.odd)
      if (!Number.isFinite(price) || price <= 1) continue
      prices[label] = price
      bestOdds[label] = Math.max(bestOdds[label], price)
    }

    if (!prices.home || !prices.draw || !prices.away) continue
    const implied = {
      home: 1 / prices.home,
      draw: 1 / prices.draw,
      away: 1 / prices.away,
    }
    const overround = implied.home + implied.draw + implied.away
    if (overround <= 0) continue
    samples.push({
      home: implied.home / overround,
      draw: implied.draw / overround,
      away: implied.away / overround,
    })
    overrounds.push(overround)
  }

  if (samples.length === 0) return null
  const average = (outcome: FootballOutcome) =>
    Math.round((samples.reduce((sum, sample) => sum + sample[outcome], 0) / samples.length) * 1000) / 10

  return {
    bookmakerCount: samples.length,
    probabilities: { home: average("home"), draw: average("draw"), away: average("away") },
    bestOdds,
    averageMarginPercent:
      Math.round(((overrounds.reduce((sum, overround) => sum + overround, 0) / overrounds.length - 1) * 100) * 10) /
      10,
  }
}

function pagingTotal(data: unknown): number {
  const total = Number(asRecord(asRecord(data).paging).total)
  return Number.isInteger(total) && total > 0 ? total : 1
}

function readDailySlateCache(key: string): UnknownRecord | null {
  const cached = dailySlateCache.get(key)
  if (!cached) return null
  if (cached.expiresAt <= Date.now()) {
    dailySlateCache.delete(key)
    return null
  }
  return cached.value
}

function writeDailySlateCache(key: string, value: UnknownRecord): UnknownRecord {
  if (dailySlateCache.size >= 100) {
    for (const [cacheKey, cached] of dailySlateCache) {
      if (cached.expiresAt <= Date.now()) dailySlateCache.delete(cacheKey)
    }
    if (dailySlateCache.size >= 100) dailySlateCache.delete(dailySlateCache.keys().next().value as string)
  }
  dailySlateCache.set(key, { expiresAt: Date.now() + dailySlateCacheMs, value })
  return value
}

interface FallbackDailyFootballResult {
  available: boolean
  complete: boolean
  error: string | null
  matches: UnknownRecord[]
}

export function theSportsDbQueryDates(date: string): string[] {
  const middayUtc = Date.parse(`${date}T12:00:00Z`)
  if (!Number.isFinite(middayUtc)) return [date]
  return [-1, 0, 1].map((offset) => new Date(middayUtc + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10))
}

function normalizedSportsDbTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null
  const timestamp = value.trim()
  return /(?:Z|[+-]\d{2}:?\d{2})$/u.test(timestamp) ? timestamp : `${timestamp}Z`
}

export function normalizeTheSportsDbDailyEvents(
  events: unknown[],
  requestedDate: string,
  timezone: string,
): UnknownRecord[] {
  const matches = events.flatMap((value): UnknownRecord[] => {
    const event = asRecord(value)
    const timestamp = normalizedSportsDbTimestamp(event.strTimestamp)
    const localized = timestamp ? formatEventTime(timestamp, { timeZone: timezone }) : null
    const providerDate = typeof event.dateEvent === "string" ? event.dateEvent : null
    const localDate = localized?.localDate ?? providerDate
    if (localDate !== requestedDate) return []

    const providerTime = typeof event.strTime === "string" ? event.strTime.slice(0, 5) : null
    const rawStatus = String(event.strStatus ?? "").trim()
    const hasScore =
      (event.intHomeScore !== null && event.intHomeScore !== undefined) ||
      (event.intAwayScore !== null && event.intAwayScore !== undefined)
    const isTerminal = /finished|full\s*time|after\s+extra|penalt|cancel|postpon|abandon|awarded|^ft$/iu.test(rawStatus)
    const isLive = /live|half|quarter|period|in\s+progress|^\d+h$/iu.test(rawStatus)
    const isScheduled = /not\s+started|scheduled|^ns$/iu.test(rawStatus)
    const kickoff = timestamp ? Date.parse(timestamp) : Number.NaN
    const isUpcoming =
      !hasScore &&
      !isTerminal &&
      !isLive &&
      (isScheduled || (!rawStatus && (!Number.isFinite(kickoff) || kickoff > Date.now())))
    const status = isUpcoming ? "NS" : rawStatus || (hasScore ? "FT" : "unknown")

    return [{
      fixtureId: typeof event.idEvent === "string" ? event.idEvent : null,
      startTime: timestamp,
      localDate,
      localTime: localized?.localTime ?? providerTime,
      timeZone: localized?.timeZone ?? null,
      timePrecision: localized ? "timezone-converted" : "provider-local",
      status,
      isUpcoming,
      tournament: typeof event.strLeague === "string" ? event.strLeague : null,
      country: typeof event.strCountry === "string" ? event.strCountry : null,
      round: typeof event.intRound === "string" ? event.intRound : null,
      home: { id: null, name: typeof event.strHomeTeam === "string" ? event.strHomeTeam : null },
      away: { id: null, name: typeof event.strAwayTeam === "string" ? event.strAwayTeam : null },
      market: null,
    }]
  })

  const deduplicated = new Map<string, UnknownRecord>()
  for (const match of matches) {
    const key = typeof match.fixtureId === "string" && match.fixtureId
      ? `id:${match.fixtureId}`
      : `${String(match.startTime ?? "")}:${JSON.stringify(match.home)}:${JSON.stringify(match.away)}`
    deduplicated.set(key, match)
  }
  return [...deduplicated.values()]
}

async function fetchTheSportsDbDailyFootball(
  date: string,
  timezone: string,
): Promise<FallbackDailyFootballResult> {
  const pages = await Promise.all(theSportsDbQueryDates(date).map(async (providerDate) => {
    try {
      const response = await fetch(
        theSportsDbV1Url(`/eventsday.php?d=${encodeURIComponent(providerDate)}&s=Soccer`),
        { cache: "no-store", signal: AbortSignal.timeout(toolTimeoutMs) },
      )
      if (!response.ok) return { error: `TheSportsDB ${providerDate} status ${response.status}`, events: null }
      const payload = asRecord(await response.json())
      return { error: null, events: Array.isArray(payload.events) ? payload.events : [] }
    } catch (error) {
      return {
        error: error instanceof Error ? `TheSportsDB ${providerDate}: ${error.message}` : `TheSportsDB ${providerDate} unavailable`,
        events: null,
      }
    }
  }))
  const availablePages = pages.filter((page): page is { error: null; events: unknown[] } => page.events !== null)
  const errors = pages.flatMap((page) => page.error ? [page.error] : [])
  return {
    available: availablePages.length > 0,
    complete: availablePages.length === pages.length,
    error: errors.length > 0 ? errors.join("; ") : null,
    matches: normalizeTheSportsDbDailyEvents(availablePages.flatMap((page) => page.events), date, timezone),
  }
}

function buildFallbackDailySlate(args: {
  date: string
  timezone: string
  primaryError: string | null
  fallback: FallbackDailyFootballResult
}): UnknownRecord {
  const { date, timezone, primaryError, fallback } = args
  const confirmedMatches = fallback.matches.map(serverConfirmedFallbackDailyFootballMatch)
  const leagues = new Set(
    confirmedMatches.map((match) => `${String(match.country ?? "")}:${String(match.tournament ?? "")}`),
  )
  const upcomingFixtures = confirmedMatches.filter((match) => match.isUpcoming === true).length
  const returnedMatches = rankDailySlateMatches(confirmedMatches)
  const crossCheckedEmpty = !primaryError && fallback.complete && confirmedMatches.length === 0

  return {
    ...provenance("TheSportsDB"),
    forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
    date,
    timezone,
    totalFixtures: confirmedMatches.length,
    leagueCount: confirmedMatches.length > 0 ? leagues.size : 0,
    upcomingFixtures,
    pricedFixtures: 0,
    unpricedFixtures: confirmedMatches.length,
    returnedFixtures: returnedMatches.length,
    matchesTruncated: returnedMatches.length < fallback.matches.length,
    oddsPages: { loaded: 0, attempted: 0, available: 0, complete: false },
    marketCoverageNote:
      "Fallback schedule coverage is partial and has no joined odds. For a selected match, fetch current H2H odds before comparing value.",
    fallback: {
      used: true,
      source: "TheSportsDB",
      coverage: "partial",
      primaryStatus: primaryError ?? "empty",
      fallbackStatus: fallback.error ?? "available",
      absenceConfirmed: crossCheckedEmpty,
      note: crossCheckedEmpty
        ? "Two schedule sources returned no fixtures, but coverage can still be incomplete."
        : "Do not claim there are no matches when absenceConfirmed is false.",
    },
    matches: returnedMatches,
  }
}

export async function searchAnyTeamData({ teamName, timeoutMs = toolTimeoutMs }: { teamName: string; timeoutMs?: number }) {
  const deadlineMs = Math.min(Math.max(timeoutMs, 1_000), toolTimeoutMs)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("TheSportsDB context timeout")), deadlineMs)
    })
    const snapshot = await Promise.race([getTheSportsDbTeamSnapshot(teamName), timeout])
    if (!snapshot) return { info: "Team not found in TheSportsDB" }
    return {
      ...provenance("TheSportsDB"),
      team: {
        name: snapshot.team.name,
        sport: snapshot.team.sport,
        league: snapshot.team.league,
        logo: snapshot.team.logo ?? null,
      },
      recentEvents: snapshot.recentEvents,
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "fetch failed" }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Server-side daily football resolver shared by the chat route and the LLM
 * tool. Prediction requests use it before generation so the selected fixture
 * is confirmed independently of the model.
 */
export async function getFootballDailyScheduleData({
  date,
  timezone,
}: FootballDailyScheduleInput): Promise<UnknownRecord> {
  const encodedDate = encodeURIComponent(date)
  const encodedTimeZone = encodeURIComponent(timezone)
  const fixturesData = await fetchWithKeyRotation(
    (key) => ({
      url: `https://v3.football.api-sports.io/fixtures?date=${encodedDate}&timezone=${encodedTimeZone}`,
      headers: { "x-apisports-key": key },
    }),
    "API_SPORTS_KEY",
  )
  const fixturesError = apiFootballError(fixturesData, "Daily football fixtures unavailable")
  const daily = fixturesError
    ? { total: 0, leagueCount: 0, leagues: [] as string[], fixtures: [] as DailyFixture[] }
    : normalizeDailyFixtures(fixturesData, { timeZone: timezone })
  if (daily.total === 0) {
    const fallback = await fetchTheSportsDbDailyFootball(date, timezone)
    return buildFallbackDailySlate({ date, timezone, primaryError: fixturesError, fallback })
  }

  const allMatches = daily.fixtures.map(serverConfirmedDailyFootballMatch)
  const matches = rankDailySlateMatches(allMatches)
  return {
    ...provenance("API-Football"),
    forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
    date,
    timezone,
    marketIndependent: true,
    totalFixtures: daily.total,
    leagueCount: daily.leagueCount,
    upcomingFixtures: allMatches.filter((match) => match.isUpcoming).length,
    returnedFixtures: matches.length,
    matchesTruncated: matches.length < allMatches.length,
    matches,
  }
}

export const sportsTools = {
  searchEsportsMatches: tool({
    description:
      "Search upcoming and recent esports matches (CS2, Dota 2, LoL, Valorant) for one or two teams via PandaScore, with kickoff rendered in the user's timezone. Use this FIRST for any esports query to find the exact match.",
    inputSchema: z.object({
      teamName: z.string().describe("Team name to search for, e.g. 'Natus Vincere'"),
      opponentName: z.string().optional().describe("Optional second team used to confirm the exact fixture"),
      game: z.enum(["cs2", "csgo", "dota2", "lol", "valorant"]).describe("The esports discipline"),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: async ({ teamName, opponentName, game, timezone }) => {
      const result = await searchEsportsMatchesData({
        teamNames: opponentName ? [teamName, opponentName] : [teamName],
        game,
        timezone,
      })
      return result.events.length > 0 ? result.events : result
    },
  }),

  getEsportsTeamStats: tool({
    description:
      "Get an esports team's recent match history and win/loss record via PandaScore. Use to evaluate team form.",
    inputSchema: z.object({
      teamName: z.string().describe("Team name, e.g. 'Astralis'"),
      game: z.enum(["cs2", "csgo", "dota2", "lol", "valorant"]),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: async ({ teamName, game, timezone }) => {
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
            localStart: formatKickoffForTimeZone(m.begin_at, timezone),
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
      "Search a football (soccer) team via API-Football: returns the team, its next upcoming fixtures (with tournament and user-local start time) and last finished fixtures (recent form). Use FIRST for any football query to identify the exact match.",
    inputSchema: z.object({
      teamName: z.string().describe("Football team or national team name in English, e.g. 'England' or 'Real Madrid'"),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: async ({ teamName, timezone }) => {
      const teams = await fetchWithKeyRotation(
        (key) => ({
          url: `https://v3.football.api-sports.io/teams?search=${encodeURIComponent(teamName)}`,
          headers: { "x-apisports-key": key },
        }),
        "API_SPORTS_KEY",
      )
      const teamsError = apiFootballError(teams, "Football team search unavailable")
      if (teamsError) return { error: teamsError }
      const teamsResp = teams as { response?: Array<{ team?: { id?: number; name?: string; national?: boolean } }> }
      const found = teamsResp.response?.[0]?.team
      if (!found?.id) return { error: "Team not found" }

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

      const simplify = (data: unknown, expectedUpcoming: boolean) => {
        return apiFootballResponse(data).map((f) => {
          const fixture = f.fixture as Record<string, unknown> | undefined
          const league = f.league as Record<string, unknown> | undefined
          const teamsObj = f.teams as
            | Record<string, { id?: number; name?: string; winner?: boolean | null }>
            | undefined
          const goals = f.goals as Record<string, unknown> | undefined
          const startTime = typeof fixture?.date === "string" ? fixture.date : null
          const status = String((fixture?.status as Record<string, unknown>)?.short ?? "")
          const startsAt = startTime ? Date.parse(startTime) : Number.NaN
          const isUpcoming =
            expectedUpcoming &&
            ["NS", "TBD"].includes(status) &&
            Number.isFinite(startsAt) &&
            startsAt > Date.now()
          return {
            id: fixture?.id,
            startTime,
            localStart: formatKickoffForTimeZone(fixture?.date, timezone),
            status,
            isUpcoming,
            tournament: league?.name,
            round: league?.round,
            homeId: teamsObj?.home?.id,
            home: teamsObj?.home?.name,
            awayId: teamsObj?.away?.id,
            away: teamsObj?.away?.name,
            score: goals ? `${goals.home ?? "-"}:${goals.away ?? "-"}` : undefined,
            winner: teamsObj?.home?.winner ? teamsObj?.home?.name : teamsObj?.away?.winner ? teamsObj?.away?.name : null,
          }
        })
      }

      return {
        ...provenance("API-Football"),
        forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE,
        team: { id: found.id, name: found.name, national: found.national },
        upcomingFixtures: simplify(next, true),
        recentResults: simplify(last, false),
        availability: {
          upcoming: apiFootballError(next, "Upcoming fixtures") ?? "available",
          recent: apiFootballError(last, "Recent results") ?? "available",
        },
      }
    },
  }),

  getFootballDailySchedule: tool({
    description:
      "Get football fixtures for one local calendar date across all competitions without fetching or exposing bookmaker odds. Use this first for broad today/tomorrow/watch questions so match selection and the AiCarry forecast remain market-independent.",
    inputSchema: z.object({
      date: isoDateSchema.describe("Local calendar date in YYYY-MM-DD format"),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: getFootballDailyScheduleData,
  }),

  getFootballDailySlate: tool({
    description:
      "Get football coverage for one LOCAL calendar date across all competitions. Metadata counts describe the complete provider slate; matches is a bounded shortlist ranked by upcoming status and market coverage, with vig-free Match Winner probabilities when available. Use this FIRST for broad football questions such as today's best match, what to watch, or where the market looks interesting. Only isUpcoming matches are valid upcoming recommendations. Always inspect matchesTruncated and oddsPages.complete before making any exhaustive claim.",
    inputSchema: z.object({
      date: isoDateSchema.describe("Local calendar date in YYYY-MM-DD format"),
      timezone: timeZoneSchema.describe("User's IANA timezone, e.g. 'Asia/Qyzylorda' or 'Europe/London'"),
    }),
    execute: async ({ date, timezone }) => {
      const cacheKey = `${date}|${timezone}`
      const cached = readDailySlateCache(cacheKey)
      if (cached) return cached

      const encodedDate = encodeURIComponent(date)
      const encodedTimeZone = encodeURIComponent(timezone)
      const fixturesData = await fetchWithKeyRotation(
        (key) => ({
          url: `https://v3.football.api-sports.io/fixtures?date=${encodedDate}&timezone=${encodedTimeZone}`,
          headers: { "x-apisports-key": key },
        }),
        "API_SPORTS_KEY",
      )
      const fixturesError = apiFootballError(fixturesData, "Daily football fixtures unavailable")
      const daily = fixturesError
        ? { total: 0, leagueCount: 0, leagues: [] as string[], fixtures: [] as DailyFixture[] }
        : normalizeDailyFixtures(fixturesData, { timeZone: timezone })
      if (daily.total === 0) {
        const fallback = await fetchTheSportsDbDailyFootball(date, timezone)
        const fallbackSlate = buildFallbackDailySlate({ date, timezone, primaryError: fixturesError, fallback })
        return fixturesError || !fallback.available
          ? fallbackSlate
          : writeDailySlateCache(cacheKey, fallbackSlate)
      }

      const fetchOddsPage = (page: number) =>
        fetchWithKeyRotation(
          (key) => ({
            url: `https://v3.football.api-sports.io/odds?date=${encodedDate}&timezone=${encodedTimeZone}&bet=1&page=${page}`,
            headers: { "x-apisports-key": key },
          }),
          "API_SPORTS_KEY",
        )

      const firstOddsPage = await fetchOddsPage(1)
      const totalPages = pagingTotal(firstOddsPage)
      const oddsPages: unknown[] = []
      const oddsErrors: string[] = []
      let attemptedPages = 0
      const pagesToLoad = Math.min(totalPages, dailyOddsPageLimit)

      for (let page = 1; page <= pagesToLoad; page++) {
        const payload = page === 1 ? firstOddsPage : await fetchOddsPage(page)
        attemptedPages = page
        const error = apiFootballError(payload, `Daily football odds page ${page}`)
        if (error) {
          oddsErrors.push(error)
          break
        }
        oddsPages.push(payload)
      }
      if (oddsErrors.length === 0 && pagesToLoad < totalPages) {
        oddsErrors.push(
          `Daily football odds pagination capped at ${dailyOddsPageLimit} of ${totalPages} available pages.`,
        )
      }

      const oddsRows = oddsPages.flatMap(apiFootballResponse)
      const fixturesById = new Map(
        daily.fixtures
          .filter((fixture): fixture is DailyFixture & { id: number } => typeof fixture.id === "number")
          .map((fixture) => [fixture.id, fixture]),
      )
      const joinedByFixture = new Map<number, UnknownRecord>()

      for (const oddsRow of oddsRows) {
        const oddsFixture = asRecord(oddsRow.fixture)
        if (typeof oddsFixture.id !== "number") continue
        const fixture = fixturesById.get(oddsFixture.id)
        if (!fixture) continue
        const market = summarizeApiFootballWinner(oddsRow.bookmakers)
        if (!market) continue
        joinedByFixture.set(oddsFixture.id, {
          fixtureId: oddsFixture.id,
          startTime: fixture.date,
          localTime: fixture.localTime,
          status: fixture.status,
          isUpcoming: fixture.status === "NS" || fixture.status === "TBD",
          leagueId: fixture.leagueId,
          tournament: fixture.tournament,
          country: fixture.country,
          round: fixture.round,
          home: fixture.home,
          away: fixture.away,
          market,
          updatedAt: typeof oddsRow.update === "string" ? oddsRow.update : null,
        })
      }

      const allMatches = daily.fixtures
        .map((fixture): UnknownRecord => {
          const priced = typeof fixture.id === "number" ? joinedByFixture.get(fixture.id) : undefined
          if (priced) return priced
          return {
            fixtureId: fixture.id,
            startTime: fixture.date,
            localTime: fixture.localTime,
            status: fixture.status,
            isUpcoming: fixture.status === "NS" || fixture.status === "TBD",
            leagueId: fixture.leagueId,
            tournament: fixture.tournament,
            country: fixture.country,
            round: fixture.round,
            home: fixture.home,
            away: fixture.away,
            market: null,
          }
        })
      const matches = rankDailySlateMatches(allMatches)

      return writeDailySlateCache(cacheKey, {
        ...provenance("API-Football"),
        date,
        timezone,
        totalFixtures: daily.total,
        leagueCount: daily.leagueCount,
        upcomingFixtures: allMatches.filter((match) => match.isUpcoming === true).length,
        pricedFixtures: joinedByFixture.size,
        unpricedFixtures: daily.total - joinedByFixture.size,
        returnedFixtures: matches.length,
        matchesTruncated: matches.length < allMatches.length,
        oddsPages: {
          loaded: oddsPages.length,
          attempted: attemptedPages,
          available: totalPages,
          configuredLimit: dailyOddsPageLimit,
          complete: oddsPages.length === totalPages,
        },
        oddsErrors,
        marketCoverageNote:
          oddsPages.length === totalPages
            ? "All available odds pages were loaded."
            : "Odds coverage is partial; do not describe the loaded market ranking as exhaustive.",
        matches,
      })
    },
  }),

  getFootballMatchContext: tool({
    description:
      "Get verified context for an exact football fixture: venue, referee, confirmed lineups, team statistics and reported injuries. Call only after searchFootballMatches returned the fixture id.",
    inputSchema: z.object({
      fixtureId: z.number().int().positive().describe("API-Football fixture id from searchFootballMatches"),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: async ({ fixtureId, timezone }) => {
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

      const fixtureError = apiFootballError(fixtureData, "Fixture context unavailable")
      if (fixtureError) return { error: fixtureError }
      const injuryError = apiFootballError(injuryData, "Injury data unavailable")
      const match = apiFootballResponse(fixtureData)[0]
      if (!match) return { error: "Fixture context not found" }

      const fixture = match.fixture as Record<string, unknown> | undefined
      const venue = fixture?.venue as Record<string, unknown> | undefined
      const lineups = (match.lineups as Array<Record<string, unknown>> | undefined) ?? []
      const statistics = (match.statistics as Array<Record<string, unknown>> | undefined) ?? []
      const injuries = injuryError ? [] : apiFootballResponse(injuryData)

      return {
        ...provenance("API-Football"),
        fixtureId,
        localStart: formatKickoffForTimeZone(fixture?.date, timezone),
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
        availability: { injuries: injuryError ?? "available" },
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
          url: `https://v3.football.api-sports.io/fixtures/headtohead?h2h=${teamId1}-${teamId2}`,
          headers: { "x-apisports-key": key },
        }),
        "API_SPORTS_KEY",
      )
      const error = apiFootballError(data, "Head-to-head history unavailable")
      if (error) return { error }
      return {
        ...provenance("API-Football"),
        matches: normalizeHeadToHead(apiFootballResponse(data).filter(isCompletedFootballFixture), 10),
      }
    },
  }),

  searchAnyTeam: tool({
    description:
      "Universal fallback: search any sports team (any discipline) and its recent/upcoming events via TheSportsDB. Use when other tools return nothing.",
    inputSchema: z.object({
      teamName: z.string().describe("Any team name"),
    }),
    execute: searchAnyTeamData,
  }),

  listOddsSports: tool({
    description:
      "List active sport keys that have a production-capable AiCarry forecast model. Call this FIRST if you are not sure which sportKey to use.",
    inputSchema: z.object({}),
    execute: async () => {
      const data = await fetchWithKeyRotation(
        (key) => ({ url: `https://api.the-odds-api.com/v4/sports/?apiKey=${key}` }),
        "ODDS_API_KEY",
      )
      if (Array.isArray(data)) {
        return data
          .filter((s: Record<string, unknown>) => typeof s.key === "string" && sportRegistry.canFeature({
            sport: String(s.group ?? s.title ?? s.key),
            sportKey: s.key,
            tournament: String(s.title ?? s.key),
          }))
          .map((s: Record<string, unknown>) => ({ key: s.key, title: s.title, group: s.group }))
      }
      return data
    },
  }),

  searchUpcomingEvents: tool({
    description:
      "Search scheduled events up to 30 days ahead without using bookmaker prices. Returns only sport keys with an implemented AiCarry forecast model.",
    inputSchema: z.object({
      teamFilter: z.string().min(2).max(80).optional().describe("Optional participant/team name"),
      sportKey: z.string().min(2).max(120).optional().describe("Optional active sport key from listOddsSports"),
      daysAhead: z.number().int().min(1).max(30).default(30),
      timezone: timeZoneSchema.describe("User's IANA timezone"),
    }),
    execute: searchUpcomingEventsData,
  }),

  getMatchOdds: tool({
    description:
      "Get bookmaker odds and user-local kickoff times for upcoming matches in one sport via The Odds API, optionally filtered by team name. Common keys: 'soccer_uefa_european_championship', 'soccer_fifa_world_cup', 'soccer_epl', 'soccer_uefa_champs_league', 'mma_mixed_martial_arts'. If the key returns an error or no match, call listOddsSports to find the right key and retry.",
    inputSchema: z.object({
      sportKey: z.string().describe("Odds API sport key"),
      teamFilter: z.string().optional().describe("Optional team name to filter events, e.g. 'England'"),
      timezone: timeZoneSchema.describe("User's IANA timezone used to render every kickoff locally"),
    }),
    execute: async ({ sportKey, teamFilter, timezone }) => {
      const data = await fetchWithKeyRotation(
        (key) => ({
          url: `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${key}&regions=eu&markets=h2h&oddsFormat=decimal`,
        }),
        "ODDS_API_KEY",
      )
      if (Array.isArray(data)) {
        const events = filterOddsEventsByTeam(data as Array<Record<string, unknown>>, teamFilter)
        return events.slice(0, 10).map((ev) => {
          const bookmakers = (ev.bookmakers as Array<Record<string, unknown>>) ?? []
          return {
            ...provenance("The Odds API"),
            home_team: ev.home_team,
            away_team: ev.away_team,
            commence_time: ev.commence_time,
            localStart: formatKickoffForTimeZone(ev.commence_time, timezone),
            marketConsensus: summarizeH2HMarket(bookmakers),
            sampleBookmakers: bookmakers.slice(0, 2),
          }
        })
      }
      return data
    },
  }),
}
