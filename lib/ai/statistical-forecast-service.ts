import {
  calculateGenericRatingForecast,
  type AiCarryForecast,
  type HistoricalFootballMatch,
} from "./forecast-engine"
import { buildFootballPreMatchFeatures, predictFootballMatch } from "./football-model"
import {
  calibratedProbabilities,
  getHistoryImportProgress,
  listPendingFootballForecasts,
  loadHistoricalMatchesForTeams,
  persistHistoricalMatches,
  persistStatisticalForecast,
  recordModelResult,
  rebuildModelMetrics,
  saveHistoryImportProgress,
} from "./model-store"
import { getTheSportsDbTeamSnapshot } from "./the-sports-db"
import { nflForecastService } from "./nfl-forecast-service"
import { tennisForecastService } from "./tennis-forecast-service"
import type { ServerForecastRequest } from "./server-forecast-request"
import { sportRegistry, type SportProfileId } from "./sport-profiles"
import {
  baseballForecastService,
  basketballForecastService,
  hockeyForecastService,
  nflRegularForecastService,
  TeamSportForecastService,
} from "./team-sport-forecast-service"

type UnknownRecord = Record<string, unknown>

const API_FOOTBALL_BASE_URL = "https://v3.football.api-sports.io"
const serviceTimeoutMs = Math.min(Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000), 20_000)
const fixtureStartToleranceMs = 36 * 60 * 60_000
const FORECAST_DATA_VERSION = "sport-profile-v1"
const MAX_FROZEN_FORECAST_CACHE = 500

interface FrozenForecastCacheEntry {
  expiresAt: number
  forecast: AiCarryForecast
}

const frozenForecastCache = new Map<string, FrozenForecastCacheEntry>()
const frozenForecastLoads = new Map<string, Promise<AiCarryForecast>>()

function frozenForecastCacheKey(request: ServerForecastRequest): string {
  return `${FORECAST_DATA_VERSION}:${request.eventId}`
}

function frozenForecastCacheTtlMs(startTime: string): number {
  const millisecondsUntilStart = Date.parse(startTime) - Date.now()
  if (!Number.isFinite(millisecondsUntilStart)) return 15 * 60_000
  if (millisecondsUntilStart > 24 * 60 * 60_000) return 60 * 60_000
  if (millisecondsUntilStart > 6 * 60 * 60_000) return 45 * 60_000
  if (millisecondsUntilStart > 60 * 60_000) return 20 * 60_000
  return 5 * 60_000
}

function pruneFrozenForecastCache(now = Date.now()) {
  for (const [key, value] of frozenForecastCache) {
    if (value.expiresAt <= now) frozenForecastCache.delete(key)
  }
  while (frozenForecastCache.size > MAX_FROZEN_FORECAST_CACHE) {
    const oldest = frozenForecastCache.keys().next().value
    if (!oldest) break
    frozenForecastCache.delete(oldest)
  }
}

export type { ServerForecastRequest } from "./server-forecast-request"

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
}

function sameTeam(left: unknown, right: unknown): boolean {
  const first = normalized(left)
  const second = normalized(right)
  return Boolean(first && second && (first === second || first.includes(second) || second.includes(first)))
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function roundToHundred(values: Array<{ key: string; value: number }>): Record<string, number> {
  const floors = values.map((item) => ({ ...item, floor: Math.floor(item.value), fraction: item.value - Math.floor(item.value) }))
  let remainder = 100 - floors.reduce((sum, item) => sum + item.floor, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index += 1, remainder -= 1) floors[index].floor += 1
  return Object.fromEntries(floors.map((item) => [item.key, item.floor]))
}

async function applyStoredCalibration(
  forecast: AiCarryForecast,
  input: { sport: string; leagueId?: string | null },
): Promise<AiCarryForecast> {
  try {
    const adjusted = await calibratedProbabilities({
      modelVersion: forecast.formulaVersion,
      sport: input.sport,
      leagueId: input.leagueId,
      probabilities: forecast.probabilities,
    })
    const total = Object.values(adjusted).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0)
    if (total <= 0) return forecast
    return {
      ...forecast,
      probabilities: roundToHundred(Object.entries(adjusted).map(([key, value]) => ({ key, value: (value / total) * 100 }))),
    }
  } catch (error) {
    console.warn("[aicarry] Unable to load model calibration:", error)
    return forecast
  }
}

function collectKeys(prefix: string): string[] {
  const keys = [process.env[prefix]].filter((value): value is string => Boolean(value))
  for (let index = 2; index <= 10; index += 1) {
    const key = process.env[`${prefix}_${index}`]
    if (key) keys.push(key)
  }
  return keys
}

function configuredNumbers(name: string): number[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0)
}

async function fetchApiFootball(path: string): Promise<unknown> {
  const keys = collectKeys("API_SPORTS_KEY")
  if (keys.length === 0) return { error: "API_SPORTS_KEY_not_configured" }

  for (const key of keys) {
    try {
      const response = await fetch(`${API_FOOTBALL_BASE_URL}${path}`, {
        headers: { "x-apisports-key": key },
        cache: "no-store",
        signal: AbortSignal.timeout(serviceTimeoutMs),
      })
      if (response.ok) return await response.json()
      if (![401, 403, 429].includes(response.status)) return { error: `api_football_status_${response.status}` }
    } catch {
      // Try a rotated key. The caller receives a factual provider error only
      // when none of the configured server credentials can answer.
    }
  }
  return { error: "api_football_unavailable" }
}

function apiFootballRows(value: unknown): UnknownRecord[] {
  const response = asRecord(value).response
  return Array.isArray(response) ? response.filter((item): item is UnknownRecord => Boolean(item && typeof item === "object" && !Array.isArray(item))) : []
}

function apiFootballHasError(value: unknown): boolean {
  const record = asRecord(value)
  return typeof record.error === "string" || Boolean(record.errors && (
    Array.isArray(record.errors) ? record.errors.length : Object.keys(asRecord(record.errors)).length
  ))
}

function apiFootballPageCount(value: unknown): number {
  const paging = asRecord(asRecord(value).paging)
  const total = finiteNumber(paging.total)
  return total === null ? 1 : Math.min(Math.max(Math.floor(total), 1), 1_000)
}

interface ApiFootballTeam {
  id: string
  name: string
}

function apiFootballTeam(row: UnknownRecord): ApiFootballTeam | null {
  const id = finiteNumber(row.id)
  const name = typeof row.name === "string" ? row.name.trim() : ""
  return id !== null && name ? { id: String(id), name } : null
}

async function findApiFootballTeam(name: string): Promise<ApiFootballTeam | null> {
  const data = await fetchApiFootball(`/teams?search=${encodeURIComponent(name)}`)
  if (apiFootballHasError(data)) return null
  const candidates = apiFootballRows(data)
    .map((row) => apiFootballTeam(asRecord(row.team)))
    .filter((team): team is ApiFootballTeam => Boolean(team))
  return candidates.find((team) => sameTeam(team.name, name)) ?? null
}

interface ApiFootballFixture {
  id: string
  kickoffAt: string
  leagueId?: string
  season?: number
  home: ApiFootballTeam
  away: ApiFootballTeam
}

function apiFootballFixture(row: UnknownRecord): ApiFootballFixture | null {
  const fixture = asRecord(row.fixture)
  const league = asRecord(row.league)
  const teams = asRecord(row.teams)
  const id = finiteNumber(fixture.id)
  const kickoffAt = typeof fixture.date === "string" ? fixture.date : ""
  const home = apiFootballTeam(asRecord(teams.home))
  const away = apiFootballTeam(asRecord(teams.away))
  if (id === null || !kickoffAt || !home || !away || !Number.isFinite(Date.parse(kickoffAt))) return null
  const leagueId = finiteNumber(league.id)
  return {
    id: String(id),
    kickoffAt,
    leagueId: leagueId === null ? undefined : String(leagueId),
    season: finiteNumber(league.season) ?? undefined,
    home,
    away,
  }
}

async function resolveApiFootballFixture(request: ServerForecastRequest, home: ApiFootballTeam, away: ApiFootballTeam): Promise<ApiFootballFixture | null> {
  const requestedTime = Date.parse(request.startTime)
  if (!Number.isFinite(requestedTime)) return null
  const data = await fetchApiFootball(`/fixtures?team=${encodeURIComponent(home.id)}&next=20`)
  if (apiFootballHasError(data)) return null
  const candidates = apiFootballRows(data)
    .map(apiFootballFixture)
    .filter((fixture): fixture is ApiFootballFixture => Boolean(fixture))
    .filter((fixture) => fixture.home.id === home.id && fixture.away.id === away.id)
    .filter((fixture) => Math.abs(Date.parse(fixture.kickoffAt) - requestedTime) <= fixtureStartToleranceMs)
  if (candidates.length === 0) return null
  return candidates.sort((left, right) =>
    Math.abs(Date.parse(left.kickoffAt) - requestedTime) - Math.abs(Date.parse(right.kickoffAt) - requestedTime),
  )[0] ?? null
}

function historicalFixture(row: UnknownRecord): HistoricalFootballMatch | null {
  const fixture = asRecord(row.fixture)
  const teams = asRecord(row.teams)
  const goals = asRecord(row.goals)
  const league = asRecord(row.league)
  const status = asRecord(fixture.status)
  const id = finiteNumber(fixture.id)
  const kickoffAt = typeof fixture.date === "string" ? fixture.date : ""
  const home = apiFootballTeam(asRecord(teams.home))
  const away = apiFootballTeam(asRecord(teams.away))
  const homeGoals = finiteNumber(goals.home)
  const awayGoals = finiteNumber(goals.away)
  if (
    id === null || !kickoffAt || !Number.isFinite(Date.parse(kickoffAt)) || !home || !away ||
    homeGoals === null || awayGoals === null ||
    !["FT", "AET", "PEN", "AWD", "WO"].includes(String(status.short ?? ""))
  ) return null
  const leagueId = finiteNumber(league.id)
  return {
    id: String(id),
    kickoffAt,
    homeTeamId: home.id,
    awayTeamId: away.id,
    homeGoals,
    awayGoals,
    homeTeamName: home.name,
    awayTeamName: away.name,
    provider: "API-Football",
    status: String(status.short ?? "FT"),
    leagueId: leagueId === null ? null : String(leagueId),
    season: finiteNumber(league.season),
  }
}

async function apiFootballHistory(teamId: string): Promise<HistoricalFootballMatch[]> {
  const data = await fetchApiFootball(`/fixtures?team=${encodeURIComponent(teamId)}&last=20`)
  if (apiFootballHasError(data)) return []
  return apiFootballRows(data)
    .map(historicalFixture)
    .filter((match): match is HistoricalFootballMatch => Boolean(match))
}

/**
 * Imports a bounded set of pages for one configured league-season per run.
 * A 3–5 season corpus grows in scheduled slices instead of turning a chat
 * request into a large provider crawl.
 */
export async function syncConfiguredFootballHistory(limit = 1): Promise<{
  attempted: number
  importedSeasons: number
  importedMatches: number
  completedSeasons: number
}> {
  const leagueIds = configuredNumbers("CARRY_MODEL_HISTORY_LEAGUES")
  const seasons = configuredNumbers("CARRY_MODEL_HISTORY_SEASONS")
  if (leagueIds.length === 0 || seasons.length === 0) {
    return { attempted: 0, importedSeasons: 0, importedMatches: 0, completedSeasons: 0 }
  }

  let attempted = 0
  let importedSeasons = 0
  let importedMatches = 0
  let completedSeasons = 0
  const maxImports = Math.min(Math.max(limit, 1), 3)
  const maxPagesPerSeason = Math.min(Math.max(Number(process.env.CARRY_MODEL_HISTORY_PAGES_PER_RUN) || 3, 1), 10)
  for (const leagueId of leagueIds) {
    for (const season of seasons) {
      if (importedSeasons >= maxImports) {
        return { attempted, importedSeasons, importedMatches, completedSeasons }
      }
      const scope = { sport: "football", leagueId: String(leagueId), season }
      const progress = await getHistoryImportProgress(scope)
      if (progress?.completedAt) continue

      importedSeasons += 1
      let page = Math.max(progress?.nextPage ?? 1, 1)
      let totalPages = progress?.totalPages ?? null
      let importedForSeason = progress?.importedMatches ?? 0

      for (let pageIndex = 0; pageIndex < maxPagesPerSeason; pageIndex += 1) {
        attempted += 1
        const data = await fetchApiFootball(`/fixtures?league=${leagueId}&season=${season}&page=${page}`)
        if (apiFootballHasError(data)) {
          await saveHistoryImportProgress({
            ...scope,
            nextPage: page,
            totalPages,
            importedMatches: importedForSeason,
            completedAt: null,
            lastError: "api_football_page_unavailable",
          })
          break
        }

        totalPages = apiFootballPageCount(data)
        const history = apiFootballRows(data)
          .map(historicalFixture)
          .filter((match): match is HistoricalFootballMatch => Boolean(match))
        if (history.length > 0) {
          await persistHistoricalMatches({ sport: "football", history })
          importedForSeason += history.length
          importedMatches += history.length
        }

        const completedAt = page >= totalPages ? new Date() : null
        await saveHistoryImportProgress({
          ...scope,
          nextPage: page + 1,
          totalPages,
          importedMatches: importedForSeason,
          completedAt,
        })
        if (completedAt) {
          completedSeasons += 1
          break
        }
        page += 1
      }
    }
  }
  return { attempted, importedSeasons, importedMatches, completedSeasons }
}

async function storedFootballHistory(homeTeamId: string, awayTeamId: string, kickoffAt: string): Promise<HistoricalFootballMatch[]> {
  const before = new Date(kickoffAt)
  if (!Number.isFinite(before.getTime())) return []
  try {
    return await loadHistoricalMatchesForTeams({
      sport: "football",
      homeTeamId,
      awayTeamId,
      before,
      limit: 500,
    })
  } catch (error) {
    // The live forecast remains usable while a deployment is waiting for its
    // migration, but it never invents historical data in place of the cache.
    console.warn("[aicarry] Unable to read statistical history cache:", error)
    return []
  }
}

function countConfirmedAbsences(value: unknown, teamName: string): number {
  return apiFootballRows(value).filter((entry) => sameTeam(asRecord(entry.team).name, teamName)).length
}

interface FootballForecastAttempt {
  forecast: AiCarryForecast | null
  recognizedFootball: boolean
}

async function collectFootballForecast(request: ServerForecastRequest): Promise<FootballForecastAttempt> {
  const [home, away] = await Promise.all([findApiFootballTeam(request.home), findApiFootballTeam(request.away)])
  if (!home || !away) return { forecast: null, recognizedFootball: false }
  const fixture = await resolveApiFootballFixture(request, home, away)
  // Select the football model only after the provider confirms the exact
  // home team, away team and a bounded kick-off time. Name similarity alone
  // must never send another sport through the football Poisson model.
  if (!fixture) return { forecast: null, recognizedFootball: false }
  const [homeHistory, awayHistory, storedHistory, injuries] = await Promise.all([
    apiFootballHistory(home.id),
    apiFootballHistory(away.id),
    storedFootballHistory(home.id, away.id, fixture.kickoffAt),
    fetchApiFootball(`/injuries?fixture=${encodeURIComponent(fixture.id)}`),
  ])
  const history = [...new Map([...storedHistory, ...homeHistory, ...awayHistory].map((match) => [match.id, match])).values()]
  if (history.length === 0) return { forecast: null, recognizedFootball: true }

  const confirmedAbsences = injuries && !apiFootballHasError(injuries)
  // A missing player is stored as a factual availability event. It does not
  // receive an invented percentage until player-impact ratings are trained.
  const features = buildFootballPreMatchFeatures({
    eventId: request.eventId,
    kickoffAt: fixture.kickoffAt,
    home,
    away,
    history,
    leagueId: fixture.leagueId,
    lineupImpact: { confirmed: false },
    sources: [
      { source: "API-Football", detail: "completed team fixtures and fixture metadata" },
      ...(storedHistory.length > 0
        ? [{ source: "Carry statistical history", detail: `${storedHistory.length} cached completed fixtures before kick-off` }]
        : []),
      ...(confirmedAbsences
        ? [{
            source: "API-Football", 
            detail: `reported absences: ${home.name} ${countConfirmedAbsences(injuries, home.name)}, ${away.name} ${countConfirmedAbsences(injuries, away.name)}`,
          }]
        : []),
    ],
  })
  const forecast = await applyStoredCalibration(predictFootballMatch(features), {
    sport: "football",
    leagueId: fixture.leagueId,
  })
  try {
    await persistStatisticalForecast({
      forecast,
      history,
      providerFixtureId: fixture.id,
      leagueId: fixture.leagueId,
      sport: "football",
      kickoffAt: fixture.kickoffAt,
    })
  } catch (error) {
    console.warn("[aicarry] Unable to persist football model snapshot:", error)
  }
  return { forecast, recognizedFootball: true }
}

interface SportsDbTeamHistory {
  team: { id: string; name: string }
  history: HistoricalFootballMatch[]
}

async function fetchTheSportsDbTeamHistory(name: string): Promise<SportsDbTeamHistory | null> {
  const snapshot = await getTheSportsDbTeamSnapshot(name)
  if (!snapshot) return null
  const history = snapshot.recentEvents.flatMap((event): HistoricalFootballMatch[] => {
    const idEvent = typeof event.idEvent === "string" ? event.idEvent : ""
    const kickoffAt = typeof event.strTimestamp === "string"
      ? event.strTimestamp
      : typeof event.dateEvent === "string"
        ? `${event.dateEvent}T12:00:00Z`
        : ""
    const homeGoals = finiteNumber(event.intHomeScore)
    const awayGoals = finiteNumber(event.intAwayScore)
    const homeTeamId = typeof event.idHomeTeam === "string" ? event.idHomeTeam : normalized(event.strHomeTeam)
    const awayTeamId = typeof event.idAwayTeam === "string" ? event.idAwayTeam : normalized(event.strAwayTeam)
    const competition = typeof event.strLeague === "string" ? event.strLeague.trim() : ""
    const eventName = typeof event.strEvent === "string" ? event.strEvent.trim() : ""
    if (!idEvent || !kickoffAt || homeGoals === null || awayGoals === null || !homeTeamId || !awayTeamId) return []
    return [{
      id: idEvent,
      kickoffAt,
      homeTeamId,
      awayTeamId,
      homeGoals,
      awayGoals,
      homeTeamName: typeof event.strHomeTeam === "string" ? event.strHomeTeam : homeTeamId,
      awayTeamName: typeof event.strAwayTeam === "string" ? event.strAwayTeam : awayTeamId,
      provider: "TheSportsDB",
      status: "finished",
      ...(competition ? { competition } : {}),
      ...(/preseason/iu.test(`${competition} ${eventName}`) ? { isPreseason: true } : {}),
    }]
  })
  return { team: { id: snapshot.team.id, name: snapshot.team.name }, history }
}

async function collectGenericForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const [home, away] = await Promise.all([
    fetchTheSportsDbTeamHistory(request.home),
    fetchTheSportsDbTeamHistory(request.away),
  ])
  const homeTeam = home?.team ?? { id: normalized(request.home) || request.home, name: request.home }
  const awayTeam = away?.team ?? { id: normalized(request.away) || request.away, name: request.away }
  const history = [...new Map([...(home?.history ?? []), ...(away?.history ?? [])].map((match) => [match.id, match])).values()]
  const rawForecast = calculateGenericRatingForecast({
    eventId: request.eventId,
    home: homeTeam,
    away: awayTeam,
    history,
    sources: [{ source: "TheSportsDB", detail: "completed team results" }],
    homeAdvantage: 20,
    minimumTeamHistory: 3,
    sportProfile: "team-baseline",
  })
  const sport = normalized(request.sport) || "other"
  const forecast = await applyStoredCalibration(rawForecast, { sport })
  try {
    await persistStatisticalForecast({
      forecast,
      history,
      sport,
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn("[aicarry] Unable to persist generic model snapshot:", error)
  }
  return forecast
}

async function collectTeamProfileForecast(
  request: ServerForecastRequest,
  profileId: Extract<SportProfileId, "basketball" | "american-football" | "hockey" | "baseball" | "cricket">,
): Promise<AiCarryForecast> {
  const [home, away] = await Promise.all([
    fetchTheSportsDbTeamHistory(request.home),
    fetchTheSportsDbTeamHistory(request.away),
  ])
  const homeTeam = home?.team ?? { id: normalized(request.home) || request.home, name: request.home }
  const awayTeam = away?.team ?? { id: normalized(request.away) || request.away, name: request.away }
  const history = [...new Map([...(home?.history ?? []), ...(away?.history ?? [])].map((match) => [match.id, match])).values()]
  const shared = {
    eventId: request.eventId,
    home: homeTeam,
    away: awayTeam,
    history,
    sources: [{ source: "TheSportsDB", detail: "completed team results" }],
  }
  const rawForecast = profileId === "basketball"
    ? basketballForecastService.calculateBasketball(shared)
    : profileId === "american-football"
      ? nflRegularForecastService.calculateNfl(shared)
      : profileId === "hockey"
        ? hockeyForecastService.calculateHockey(shared)
        : profileId === "baseball"
          ? baseballForecastService.calculateBaseball(shared)
          : new TeamSportForecastService().calculate({ ...shared, sport: "cricket" })
  const forecast = await applyStoredCalibration(rawForecast, { sport: profileId })
  try {
    await persistStatisticalForecast({
      forecast,
      history,
      sport: profileId,
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn(`[aicarry] Unable to persist ${profileId} model snapshot:`, error)
  }
  return forecast
}

async function collectTennisProfileForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const rawForecast = await tennisForecastService.calculate(request)
  const forecast = await applyStoredCalibration(rawForecast, { sport: "tennis" })
  try {
    // Tennis data is player-specific and intentionally does not pretend that
    // team history exists. Persisting the feature snapshot still makes future
    // calibration/backtests possible when settled results are connected.
    await persistStatisticalForecast({
      forecast,
      history: [],
      sport: "tennis",
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn("[aicarry] Unable to persist tennis model snapshot:", error)
  }
  return forecast
}

async function collectNflPreseasonForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const [home, away] = await Promise.all([
    fetchTheSportsDbTeamHistory(request.home),
    fetchTheSportsDbTeamHistory(request.away),
  ])
  const homeTeam = home?.team ?? { id: normalized(request.home) || request.home, name: request.home }
  const awayTeam = away?.team ?? { id: normalized(request.away) || request.away, name: request.away }
  const history = [...new Map([...(home?.history ?? []), ...(away?.history ?? [])].map((match) => [match.id, match])).values()]
  const rawForecast = await nflForecastService.calculate({
    eventId: request.eventId,
    home: request.home,
    away: request.away,
    startTime: request.startTime,
    homeTeam,
    awayTeam,
    history,
  })
  const forecast = await applyStoredCalibration(rawForecast, { sport: "american-football" })
  try {
    await persistStatisticalForecast({
      forecast,
      history,
      sport: "american-football",
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn("[aicarry] Unable to persist NFL preseason model snapshot:", error)
  }
  return forecast
}

/**
 * Server-only forecast entry point. The route calls it only after it has
 * independently confirmed an upcoming event and copied its sport metadata.
 */
async function calculateServerForecastUncached(request: ServerForecastRequest): Promise<AiCarryForecast> {
  if (
    !request.eventId.trim() || !request.sport.trim() || !request.sportKey.trim() ||
    !request.home.trim() || !request.away.trim() || request.home === request.away
  ) {
    throw new Error("server_forecast_identity_invalid")
  }
  const profile = sportRegistry.resolve(request)
  // The profile registry is the only sport-selection boundary. The route
  // passes a confirmed sport/sportKey; it never contains a sport switch.
  if (profile.id === "football") {
    const football = await collectFootballForecast(request)
    if (football.forecast) return football.forecast
    throw new Error("football_statistical_data_unavailable")
  }
  if (profile.id === "nfl-preseason") return collectNflPreseasonForecast(request)
  if (profile.id === "tennis") return collectTennisProfileForecast(request)
  if (profile.id === "basketball" || profile.id === "american-football" || profile.id === "hockey" || profile.id === "baseball" || profile.id === "cricket") {
    return collectTeamProfileForecast(request, profile.id)
  }
  if (profile.id === "mma" || profile.id === "boxing" || profile.id.startsWith("esports-")) {
    throw new Error(`${profile.id.replace(/-/gu, "_")}_statistical_data_unavailable`)
  }
  return collectGenericForecast(request)
}

/**
 * One event/data-version snapshot produces one frozen probability vector for
 * every UI mode. The cache contains a completed server calculation only; an
 * LLM explanation is never cached here and cannot affect the numbers.
 */
export async function calculateServerForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const key = frozenForecastCacheKey(request)
  const now = Date.now()
  pruneFrozenForecastCache(now)
  const cached = frozenForecastCache.get(key)
  if (cached && cached.expiresAt > now) return cached.forecast
  const running = frozenForecastLoads.get(key)
  if (running) return running

  const load = calculateServerForecastUncached(request)
  frozenForecastLoads.set(key, load)
  try {
    const forecast = await load
    frozenForecastCache.set(key, {
      forecast,
      expiresAt: Date.now() + frozenForecastCacheTtlMs(request.startTime),
    })
    pruneFrozenForecastCache()
    return forecast
  } finally {
    frozenForecastLoads.delete(key)
  }
}

/**
 * Settles finished football forecasts from the authoritative fixture result.
 * It is safe to call from a cron job or an ordinary forecast request: an
 * already settled event is excluded by the query.
 */
export async function settleExpiredFootballForecasts(limit = 24): Promise<{ checked: number; settled: number }> {
  const pending = await listPendingFootballForecasts(limit)
  let settled = 0
  const leagueScopes = new Map<string, { modelVersion: string; sport: string; leagueId: string | null }>()
  const globalScopes = new Map<string, { modelVersion: string; sport: string }>()

  // A small provider batch gives overdue forecasts a chance to catch up
  // without causing a burst of API-Football requests. Metrics are rebuilt
  // once after the batch rather than once for every fixture.
  for (let index = 0; index < pending.length; index += 4) {
    const results = await Promise.all(pending.slice(index, index + 4).map(async (forecast) => {
      try {
        const response = await fetchApiFootball(`/fixtures?id=${encodeURIComponent(forecast.providerFixtureId)}`)
        const finished = apiFootballRows(response)
          .map(historicalFixture)
          .find((fixture): fixture is HistoricalFootballMatch => Boolean(fixture))
        if (!finished) return null
        await recordModelResult({
          eventId: forecast.eventId,
          providerFixtureId: forecast.providerFixtureId,
          sport: "football",
          homeScore: finished.homeGoals,
          awayScore: finished.awayGoals,
          completedAt: new Date(),
          sourcePayload: finished,
          modelVersion: forecast.modelVersion,
          leagueId: forecast.leagueId,
          rebuildMetrics: false,
        })
        return forecast
      } catch (error) {
        console.warn(`[aicarry] Unable to settle model forecast ${forecast.eventId}:`, error)
        return null
      }
    }))
    for (const forecast of results) {
      if (!forecast) continue
      settled += 1
      const globalKey = `${forecast.modelVersion}:football`
      globalScopes.set(globalKey, { modelVersion: forecast.modelVersion, sport: "football" })
      if (forecast.leagueId) {
        leagueScopes.set(`${globalKey}:${forecast.leagueId}`, {
          modelVersion: forecast.modelVersion,
          sport: "football",
          leagueId: forecast.leagueId,
        })
      }
    }
  }

  for (const scope of leagueScopes.values()) await rebuildModelMetrics(scope)
  for (const scope of globalScopes.values()) await rebuildModelMetrics(scope)

  return { checked: pending.length, settled }
}
