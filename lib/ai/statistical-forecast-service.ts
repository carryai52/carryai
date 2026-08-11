import {
  NFL_PRESEASON_MODEL_VERSION,
  type AiCarryForecast,
  type HistoricalFootballMatch,
} from "./forecast-engine"
import {
  buildFootballPreMatchFeatures,
  predictFootballMatch,
  STATISTICAL_FOOTBALL_MODEL_VERSION,
  type FootballPreMatchFeatures,
  type ServerLineupImpact,
  type StatisticalFootballForecast,
} from "./football-model"
import {
  calibrationApplication,
  getHistoryImportProgress,
  listPendingFootballForecasts,
  listPendingSportForecasts,
  listHistoricalBacktestCandidates,
  listHistoricalFootballBacktestCandidates,
  loadFrozenForecastSnapshot,
  loadHistoricalMatchesForTeams,
  modelVersionMayServe,
  persistHistoricalMatches,
  persistFrozenForecastSnapshot,
  persistStatisticalForecast,
  recordModelResult,
  rebuildModelMetrics,
  saveHistoryImportProgress,
  withFrozenForecastSnapshotLock,
} from "./model-store"
import { collectTheSportsDbTeamHistory } from "./team-history-provider"
import {
  calculateNflPreseasonForecast,
  getNflForecastRuntimeTimings,
  nflForecastService,
} from "./nfl-forecast-service"
import { tennisForecastService } from "./tennis-forecast-service"
import { esportsForecastService } from "./esports-forecast-service"
import { theSportsDbV1Url } from "./the-sports-db"
import { isTheSportsDbNoResult, theSportsDbCricketOutcome, type HistoricalMatchOutcome } from "./the-sports-db-result"
import type { ServerForecastRequest } from "./server-forecast-request"
import { sportRegistry, type SportProfileId } from "./sport-profiles"
import {
  teamSportForecastService,
  teamHistorySportForecastModels,
  type TeamModelSport,
} from "./team-sport-forecast-service"
import { historicalSourcePayloadBelongsToSport } from "./sport-history-classification"
import type {
  SportForecastModel,
  SportModelEvent,
  SportModelSignal,
  SportRawPrediction,
} from "./sport-forecast-model"

type UnknownRecord = Record<string, unknown>

const API_FOOTBALL_BASE_URL = "https://v3.football.api-sports.io"
const serviceTimeoutMs = Math.min(Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000), 20_000)
const fixtureStartToleranceMs = 36 * 60 * 60_000
const FORECAST_DATA_VERSION = "sport-profile-v3"
const MAX_FROZEN_FORECAST_CACHE = 500

interface FrozenForecastCacheEntry {
  expiresAt: number
  forecast: AiCarryForecast
}

const frozenForecastCache = new Map<string, FrozenForecastCacheEntry>()
const frozenForecastLoads = new Map<string, Promise<AiCarryForecast>>()

async function awaitForecastForCaller<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task
  if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError")
  return Promise.race([
    task,
    new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason ?? new DOMException("Aborted", "AbortError")), { once: true })
    }),
  ])
}
const eventSnapshotVersions = new Map<string, string>()
const forecastRuntimeTimings = new WeakMap<object, { historicalDataMs: number; contextCollectionMs: number }>()

export function getForecastRuntimeTimings(forecast: AiCarryForecast): { historicalDataMs: number; contextCollectionMs: number } {
  return forecastRuntimeTimings.get(forecast as object) ?? { historicalDataMs: 0, contextCollectionMs: 0 }
}

export function frozenForecastSnapshotKey(request: ServerForecastRequest): string {
  const profile = sportRegistry.resolve(request)
  const ttl = frozenForecastCacheTtlMs(request.startTime)
  const automaticSnapshotWindow = Math.floor(Date.now() / ttl)
  const dataSnapshotVersion = request.dataSnapshotVersion?.trim() || `ttl-window:${automaticSnapshotWindow}`
  return `${FORECAST_DATA_VERSION}:${profile.id}:${profile.forecastModel.modelVersion}:${request.eventId}:${request.startTime}:${dataSnapshotVersion}`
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
    const application = await calibrationApplication({
      modelVersion: forecast.formulaVersion,
      sport: input.sport,
      leagueId: input.leagueId,
      probabilities: "rawProbabilities" in forecast ? forecast.rawProbabilities : forecast.probabilities,
    })
    const adjusted = application.probabilities
    const total = Object.values(adjusted).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0)
    if (total <= 0) return forecast
    const probabilities = roundToHundred(Object.entries(adjusted).map(([key, value]) => ({ key, value: (value / total) * 100 })))
    return {
      ...forecast,
      probabilities,
      ...("calibratedProbabilities" in forecast
        ? {
            calibratedProbabilities: Object.fromEntries(
              Object.entries(adjusted).map(([key, value]) => [key, value / total * 100]),
            ),
          }
        : {}),
      calibrationVersion: application.calibrationVersion,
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
  const deadline = Date.now() + serviceTimeoutMs

  for (const key of keys) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) break
    try {
      const response = await fetch(`${API_FOOTBALL_BASE_URL}${path}`, {
        headers: { "x-apisports-key": key },
        cache: "no-store",
        signal: AbortSignal.timeout(remainingMs),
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

/**
 * Replays imported football fixtures with only rows whose kickoff precedes
 * the target match. The target result is persisted after the frozen forecast,
 * producing a real chronological holdout corpus instead of synthetic scores.
 */
export async function runHistoricalFootballBacktest(limit = 24): Promise<{
  considered: number
  forecasted: number
  skippedInsufficientHistory: number
}> {
  const maximum = Math.min(Math.max(limit, 1), 50)
  const candidates = await listHistoricalFootballBacktestCandidates(
    STATISTICAL_FOOTBALL_MODEL_VERSION,
    maximum * 10,
  )
  let forecasted = 0
  let skippedInsufficientHistory = 0
  const leagues = new Set<string>()
  for (const candidate of candidates) {
    if (forecasted >= maximum) break
    const history = await loadHistoricalMatchesForTeams({
      sport: "football",
      homeTeamId: candidate.homeTeamId,
      awayTeamId: candidate.awayTeamId,
      before: candidate.kickoffAt,
      limit: 500,
    })
    const homeMatches = history.filter((match) => match.homeTeamId === candidate.homeTeamId || match.awayTeamId === candidate.homeTeamId).length
    const awayMatches = history.filter((match) => match.homeTeamId === candidate.awayTeamId || match.awayTeamId === candidate.awayTeamId).length
    if (homeMatches < 3 || awayMatches < 3) {
      skippedInsufficientHistory += 1
      continue
    }
    const eventId = `backtest:api-football:${candidate.providerFixtureId}`
    const forecast = predictFootballMatch(buildFootballPreMatchFeatures({
      eventId,
      kickoffAt: candidate.kickoffAt.toISOString(),
      home: { id: candidate.homeTeamId, name: candidate.homeTeamName },
      away: { id: candidate.awayTeamId, name: candidate.awayTeamName },
      history,
      leagueId: candidate.leagueId ?? undefined,
      lineupImpact: { confirmed: false },
      sources: [{ source: "Carry historical store", detail: "chronological pre-kickoff replay" }],
    }))
    await persistStatisticalForecast({
      forecast,
      history,
      providerFixtureId: candidate.providerFixtureId,
      leagueId: candidate.leagueId,
      sport: "football",
      kickoffAt: candidate.kickoffAt.toISOString(),
    })
    await recordModelResult({
      eventId,
      providerFixtureId: candidate.providerFixtureId,
      sport: "football",
      homeScore: candidate.homeScore,
      awayScore: candidate.awayScore,
      completedAt: candidate.kickoffAt,
      sourcePayload: candidate.sourcePayload,
      modelVersion: forecast.formulaVersion,
      leagueId: candidate.leagueId,
      rebuildMetrics: false,
    })
    if (candidate.leagueId) leagues.add(candidate.leagueId)
    forecasted += 1
  }
  if (forecasted > 0) {
    await rebuildModelMetrics({ modelVersion: STATISTICAL_FOOTBALL_MODEL_VERSION, sport: "football" })
    for (const leagueId of leagues) {
      await rebuildModelMetrics({ modelVersion: STATISTICAL_FOOTBALL_MODEL_VERSION, sport: "football", leagueId })
    }
  }
  return { considered: candidates.length, forecasted, skippedInsufficientHistory }
}

const TEAM_BACKTEST_SPORTS: readonly TeamModelSport[] = [
  "basketball",
  "american-football",
  "hockey",
  "baseball",
  "cricket-t20",
  "cricket-odi",
  "cricket-test",
  "rugby",
  "volleyball",
  "handball",
]

function replayScheduleContext(
  history: readonly HistoricalFootballMatch[],
  homeTeamId: string,
  awayTeamId: string,
  kickoffAt: Date,
) {
  const rest = (teamId: string) => {
    const latest = history
      .filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId)
      .sort((left, right) => Date.parse(right.kickoffAt) - Date.parse(left.kickoffAt))[0]
    if (!latest) return { days: null, evidenceId: null }
    const previous = Date.parse(latest.kickoffAt)
    if (!Number.isFinite(previous)) return { days: null, evidenceId: null }
    return {
      days: Math.round(Math.max(0, (kickoffAt.getTime() - previous) / 86_400_000) * 10) / 10,
      evidenceId: `schedule:${latest.id}`,
    }
  }
  const home = rest(homeTeamId)
  const away = rest(awayTeamId)
  return {
    homeRestDays: home.days,
    awayRestDays: away.days,
    evidenceIds: [home.evidenceId, away.evidenceId].filter((value): value is string => Boolean(value)),
  }
}

export interface HistoricalSportBacktestSummary {
  considered: number
  forecasted: number
  skippedInsufficientHistory: number
  bySport: Record<string, { considered: number; forecasted: number; skippedInsufficientHistory: number }>
}

/**
 * Replays every visible team-sport baseline from durable, pre-kickoff rows.
 * No live context or post-match values are read while constructing a target
 * forecast. Individual sports without a licensed historical corpus stay
 * explicitly unavailable instead of receiving synthetic evaluation scores.
 */
export async function runHistoricalSportBacktests(limitPerSport = 12): Promise<HistoricalSportBacktestSummary> {
  const maximum = Math.min(Math.max(limitPerSport, 1), 30)
  const summary: HistoricalSportBacktestSummary = {
    considered: 0,
    forecasted: 0,
    skippedInsufficientHistory: 0,
    bySport: {},
  }
  const configs = [
    ...TEAM_BACKTEST_SPORTS.map((sport) => ({ sport, modelVersion: teamHistorySportForecastModels[sport].modelVersion })),
    { sport: "nfl-preseason" as const, modelVersion: NFL_PRESEASON_MODEL_VERSION },
  ]

  for (const config of configs) {
    const candidates = (await listHistoricalBacktestCandidates({
      sport: config.sport,
      modelVersion: config.modelVersion,
      limit: maximum * 10,
    })).filter((candidate) => (
      historicalSourcePayloadBelongsToSport(candidate.sourcePayload, config.sport)
      && (config.sport !== "cricket-test" || Boolean(candidate.outcome))
    ))
    const sportSummary = { considered: candidates.length, forecasted: 0, skippedInsufficientHistory: 0 }
    const leagues = new Set<string>()
    for (const candidate of candidates) {
      if (sportSummary.forecasted >= maximum) break
      const history = await loadHistoricalMatchesForTeams({
        sport: config.sport,
        homeTeamId: candidate.homeTeamId,
        awayTeamId: candidate.awayTeamId,
        before: candidate.kickoffAt,
        limit: 500,
      })
      const eventId = `backtest:${config.sport}:${candidate.providerFixtureId}`
      let forecast: AiCarryForecast
      try {
        if (config.sport === "nfl-preseason") {
          forecast = calculateNflPreseasonForecast({
            eventId,
            home: candidate.homeTeamName,
            away: candidate.awayTeamName,
            startTime: candidate.kickoffAt.toISOString(),
            homeTeam: { id: candidate.homeTeamId, name: candidate.homeTeamName },
            awayTeam: { id: candidate.awayTeamId, name: candidate.awayTeamName },
            history,
          })
        } else {
          forecast = teamSportForecastService.calculate({
            eventId,
            sport: config.sport,
            home: { id: candidate.homeTeamId, name: candidate.homeTeamName },
            away: { id: candidate.awayTeamId, name: candidate.awayTeamName },
            history,
            sources: [{ source: "Carry historical store", detail: "chronological pre-kickoff replay" }],
            startTime: candidate.kickoffAt.toISOString(),
            scheduleContext: replayScheduleContext(
              history,
              candidate.homeTeamId,
              candidate.awayTeamId,
              candidate.kickoffAt,
            ),
          })
        }
      } catch (error) {
        if (/statistical_data_unavailable|minimum_history/u.test(error instanceof Error ? error.message : String(error))) {
          sportSummary.skippedInsufficientHistory += 1
          continue
        }
        throw error
      }
      await persistStatisticalForecast({
        forecast,
        history,
        providerFixtureId: candidate.providerFixtureId,
        leagueId: candidate.leagueId,
        sport: config.sport,
        kickoffAt: candidate.kickoffAt.toISOString(),
      })
      await recordModelResult({
        eventId,
        providerFixtureId: candidate.providerFixtureId,
        sport: config.sport,
        homeScore: candidate.homeScore,
        awayScore: candidate.awayScore,
        outcome: candidate.outcome,
        completedAt: candidate.kickoffAt,
        sourcePayload: candidate.sourcePayload,
        modelVersion: forecast.formulaVersion,
        leagueId: candidate.leagueId,
        rebuildMetrics: false,
      })
      if (candidate.leagueId) leagues.add(candidate.leagueId)
      sportSummary.forecasted += 1
    }
    if (sportSummary.forecasted > 0) {
      await rebuildModelMetrics({ modelVersion: config.modelVersion, sport: config.sport })
      for (const leagueId of leagues) {
        await rebuildModelMetrics({ modelVersion: config.modelVersion, sport: config.sport, leagueId })
      }
    }
    summary.bySport[config.sport] = sportSummary
    summary.considered += sportSummary.considered
    summary.forecasted += sportSummary.forecasted
    summary.skippedInsufficientHistory += sportSummary.skippedInsufficientHistory
  }
  return summary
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

interface FootballHistoricalData {
  home: ApiFootballTeam
  away: ApiFootballTeam
  kickoffAt: string
  leagueId?: string
  providerFixtureId?: string
  fixtureProvider: "API-Football" | "TheSportsDB"
  history: HistoricalFootballMatch[]
  sources: Array<{ source: string; detail: string }>
}

interface FootballContextData {
  lineupImpact: ServerLineupImpact
}

interface FootballRuntimePrediction extends SportRawPrediction {
  forecast: StatisticalFootballForecast
}

class FootballSportForecastModel implements SportForecastModel<
  FootballHistoricalData,
  FootballContextData,
  FootballPreMatchFeatures,
  FootballRuntimePrediction
> {
  readonly id = "football-poisson-dixon-coles"
  readonly modelVersion = STATISTICAL_FOOTBALL_MODEL_VERSION

  async collectHistoricalData(event: SportModelEvent): Promise<FootballHistoricalData> {
    if (event.sportKey !== "sportsdb_soccer") {
      const [home, away] = await Promise.all([findApiFootballTeam(event.home), findApiFootballTeam(event.away)])
      if (home && away) {
        const [fixture, homeHistory, awayHistory, storedHistory] = await Promise.all([
          resolveApiFootballFixture(event, home, away),
          apiFootballHistory(home.id),
          apiFootballHistory(away.id),
          storedFootballHistory(home.id, away.id, event.startTime),
        ])
        if (fixture) {
          const history = [...new Map([...storedHistory, ...homeHistory, ...awayHistory].map((match) => [match.id, match])).values()]
          if (history.length > 0) {
            return {
              home,
              away,
              kickoffAt: fixture.kickoffAt,
              leagueId: fixture.leagueId,
              providerFixtureId: fixture.id,
              fixtureProvider: "API-Football",
              history,
              sources: [
                { source: "API-Football", detail: "completed team fixtures and fixture metadata" },
                ...(storedHistory.length > 0
                  ? [{ source: "Carry statistical history", detail: `${storedHistory.length} cached completed fixtures before kick-off` }]
                  : []),
              ],
            }
          }
        }
      }
    }

    const historical = await collectTheSportsDbTeamHistory(event)
    const homeMatches = historical.history.filter((match) => match.homeTeamId === historical.home.id || match.awayTeamId === historical.home.id).length
    const awayMatches = historical.history.filter((match) => match.homeTeamId === historical.away.id || match.awayTeamId === historical.away.id).length
    if (homeMatches < 3 || awayMatches < 3) throw new Error("football_statistical_data_unavailable")
    return {
      home: historical.home,
      away: historical.away,
      kickoffAt: event.startTime,
      leagueId: event.league,
      ...(historical.providerFixtureId
        ? { providerFixtureId: historical.providerFixtureId }
        : event.sportKey === "sportsdb_soccer"
          ? { providerFixtureId: event.eventId }
          : {}),
      fixtureProvider: "TheSportsDB",
      history: historical.history,
      sources: [{ source: "TheSportsDB", detail: "completed football results before kick-off" }],
    }
  }

  async collectContext(_event: SportModelEvent): Promise<FootballContextData> {
    void _event
    return { lineupImpact: { confirmed: false } }
  }

  buildFeatures(
    event: SportModelEvent,
    historical: FootballHistoricalData,
    context: FootballContextData,
  ): FootballPreMatchFeatures {
    return buildFootballPreMatchFeatures({
      eventId: event.eventId,
      kickoffAt: historical.kickoffAt,
      home: historical.home,
      away: historical.away,
      history: historical.history,
      leagueId: historical.leagueId,
      lineupImpact: context.lineupImpact,
      sources: historical.sources,
    })
  }

  predict(features: FootballPreMatchFeatures): FootballRuntimePrediction {
    const forecast = predictFootballMatch(features)
    return { probabilities: forecast.rawProbabilities, forecast }
  }

  async calibrate(rawPrediction: FootballRuntimePrediction): Promise<FootballRuntimePrediction> {
    const forecast = await applyStoredCalibration(rawPrediction.forecast, {
      sport: "football",
      leagueId: rawPrediction.forecast.features.leagueId === undefined || rawPrediction.forecast.features.leagueId === null
        ? rawPrediction.forecast.features.leagueId
        : String(rawPrediction.forecast.features.leagueId),
    }) as StatisticalFootballForecast
    return { probabilities: forecast.calibratedProbabilities, forecast }
  }

  buildSignals(_features: FootballPreMatchFeatures, prediction: SportRawPrediction): SportModelSignal[] {
    return (prediction as FootballRuntimePrediction).forecast.signals
  }

  async calculate(event: SportModelEvent): Promise<StatisticalFootballForecast> {
    const historicalStartedAt = Date.now()
    const [historical, context] = await Promise.all([
      this.collectHistoricalData(event),
      this.collectContext(event),
    ])
    const features = this.buildFeatures(event, historical, context)
    const raw = this.predict(features)
    const calibrated = await this.calibrate(raw)
    this.buildSignals(features, calibrated)
    const forecast = calibrated.forecast
    forecastRuntimeTimings.set(forecast as object, { historicalDataMs: Date.now() - historicalStartedAt, contextCollectionMs: 0 })
    try {
      await persistStatisticalForecast({
        forecast,
        history: historical.history,
        providerFixtureId: historical.providerFixtureId,
        fixtureProvider: historical.fixtureProvider,
        leagueId: historical.leagueId,
        sport: "football",
        kickoffAt: historical.kickoffAt,
      })
    } catch (error) {
      console.warn("[aicarry] Unable to persist football model snapshot:", error)
    }
    return forecast
  }
}

const footballSportForecastModel = new FootballSportForecastModel()

async function collectTeamProfileForecast(
  request: ServerForecastRequest,
  profileId: Extract<SportProfileId,
    | "basketball"
    | "american-football"
    | "hockey"
    | "baseball"
    | "cricket-t20"
    | "cricket-odi"
    | "cricket-test"
    | "rugby"
    | "volleyball"
    | "handball"
  >,
): Promise<AiCarryForecast> {
  const historicalStartedAt = Date.now()
  const runtimeModel = teamHistorySportForecastModels[profileId]
  const calculated = await runtimeModel.calculate({
    eventId: request.eventId,
    sport: request.sport,
    sportKey: request.sportKey,
    league: request.tournament,
    home: request.home,
    away: request.away,
    startTime: request.startTime,
  })
  const historicalDataMs = Date.now() - historicalStartedAt
  const historical = calculated.historical
  const history = historical.history
  const rawForecast = calculated.forecast
  const forecast = await applyStoredCalibration(rawForecast, {
    sport: profileId,
    leagueId: request.tournament,
  })
  forecastRuntimeTimings.set(forecast as object, { historicalDataMs, contextCollectionMs: 0 })
  try {
    await persistStatisticalForecast({
      forecast,
      history,
      providerFixtureId: historical.providerFixtureId,
      fixtureProvider: "TheSportsDB",
      sport: profileId,
      leagueId: request.tournament,
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn(`[aicarry] Unable to persist ${profileId} model snapshot:`, error)
  }
  return forecast
}

async function collectTennisProfileForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const historicalStartedAt = Date.now()
  const rawForecast = await tennisForecastService.calculate(request)
  const forecast = await applyStoredCalibration(rawForecast, {
    sport: "tennis",
    leagueId: request.tournament,
  })
  forecastRuntimeTimings.set(forecast as object, { historicalDataMs: Date.now() - historicalStartedAt, contextCollectionMs: 0 })
  try {
    // Tennis data is player-specific and intentionally does not pretend that
    // team history exists. Persisting the feature snapshot still makes future
    // calibration/backtests possible when settled results are connected.
    await persistStatisticalForecast({
      forecast,
      history: [],
      sport: "tennis",
      leagueId: request.tournament,
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn("[aicarry] Unable to persist tennis model snapshot:", error)
  }
  return forecast
}

async function collectEsportsProfileForecast(
  request: ServerForecastRequest,
  profileId: Extract<SportProfileId, "esports-cs2" | "esports-dota2" | "esports-lol" | "esports-valorant">,
): Promise<AiCarryForecast> {
  const historicalStartedAt = Date.now()
  const rawForecast = await esportsForecastService.calculate(request, profileId)
  const forecast = await applyStoredCalibration(rawForecast, {
    sport: profileId,
    leagueId: request.tournament,
  })
  forecastRuntimeTimings.set(forecast as object, { historicalDataMs: Date.now() - historicalStartedAt, contextCollectionMs: 0 })
  try {
    await persistStatisticalForecast({
      forecast,
      history: [],
      sport: profileId,
      leagueId: request.tournament,
      kickoffAt: request.startTime,
    })
  } catch (error) {
    console.warn(`[aicarry] Unable to persist ${profileId} model snapshot:`, error)
  }
  return forecast
}

async function collectNflPreseasonForecast(request: ServerForecastRequest): Promise<AiCarryForecast> {
  const collectionStartedAt = Date.now()
  const { forecast: rawForecast, historical } = await nflForecastService.calculateEvent({
    eventId: request.eventId,
    sport: request.sport,
    sportKey: request.sportKey,
    league: request.tournament,
    home: request.home,
    away: request.away,
    startTime: request.startTime,
  })
  const nflRuntime = getNflForecastRuntimeTimings(rawForecast)
  const historicalDataMs = Math.max(0, Date.now() - collectionStartedAt - nflRuntime.contextCollectionMs)
  const forecast = await applyStoredCalibration(rawForecast, {
    sport: "nfl-preseason",
    leagueId: request.tournament,
  })
  forecastRuntimeTimings.set(forecast as object, {
    historicalDataMs,
    contextCollectionMs: nflRuntime.contextCollectionMs,
  })
  try {
    await persistStatisticalForecast({
      forecast,
      history: historical.history,
      providerFixtureId: historical.providerFixtureId,
      fixtureProvider: historical.fixtureProvider,
      sport: "nfl-preseason",
      leagueId: request.tournament,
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
  if (profile.id === "mma" || profile.id === "boxing") {
    throw new Error(`${profile.id.replace(/-/gu, "_")}_statistical_data_unavailable`)
  }
  const implementedProfile = profile.id === "football" || profile.id === "nfl-preseason" || profile.id === "tennis" ||
    profile.id === "basketball" || profile.id === "american-football" || profile.id === "hockey" ||
    profile.id === "baseball" || profile.id === "cricket-t20" || profile.id === "cricket-odi" ||
    profile.id === "cricket-test" || profile.id === "rugby" || profile.id === "volleyball" || profile.id === "handball" ||
    profile.id === "esports-cs2" || profile.id === "esports-dota2" || profile.id === "esports-lol" || profile.id === "esports-valorant"
  if (!implementedProfile) throw new Error(`unsupported_sport_key:${request.sportKey}`)
  if (!(await modelVersionMayServe({ sport: profile.id, modelVersion: profile.forecastModel.modelVersion }))) {
    throw new Error(`model_not_promoted:${profile.id}:${profile.forecastModel.modelVersion}`)
  }
  // The profile registry is the only sport-selection boundary. The route
  // passes a confirmed sport/sportKey; it never contains a sport switch.
  if (profile.id === "football") {
    return footballSportForecastModel.calculate({
      eventId: request.eventId,
      sport: request.sport,
      sportKey: request.sportKey,
      league: request.tournament,
      home: request.home,
      away: request.away,
      startTime: request.startTime,
    })
  }
  if (profile.id === "nfl-preseason") return collectNflPreseasonForecast(request)
  if (profile.id === "tennis") return collectTennisProfileForecast(request)
  if (
    profile.id === "esports-cs2" || profile.id === "esports-dota2" ||
    profile.id === "esports-lol" || profile.id === "esports-valorant"
  ) return collectEsportsProfileForecast(request, profile.id)
  if (
    profile.id === "basketball" || profile.id === "american-football" || profile.id === "hockey" ||
    profile.id === "baseball" || profile.id === "cricket-t20" || profile.id === "cricket-odi" ||
    profile.id === "cricket-test" || profile.id === "rugby" || profile.id === "volleyball" || profile.id === "handball"
  ) {
    return collectTeamProfileForecast(request, profile.id)
  }
  throw new Error(`unsupported_sport_key:${request.sportKey}`)
}

/** Invalidates a frozen event after a newly verified lineup/QB/injury fact. */
export function invalidateFrozenForecastForEvent(eventId: string): void {
  for (const key of frozenForecastCache.keys()) {
    if (key.includes(`:${eventId}:`)) frozenForecastCache.delete(key)
  }
}

/**
 * One event/data-version snapshot produces one frozen probability vector for
 * every UI mode. The cache contains a completed server calculation only; an
 * LLM explanation is never cached here and cannot affect the numbers.
 */
export async function calculateServerForecast(
  request: ServerForecastRequest,
  options: { signal?: AbortSignal } = {},
): Promise<AiCarryForecast> {
  const profile = sportRegistry.resolve(request)
  let effectiveRequest = request
  if (profile.id === "nfl-preseason") {
    const contextSnapshot = await nflForecastService.refreshContextSnapshot({
      eventId: request.eventId,
      sport: request.sport,
      sportKey: request.sportKey,
      league: request.tournament,
      home: request.home,
      away: request.away,
      startTime: request.startTime,
    })
    if (contextSnapshot.changed) invalidateFrozenForecastForEvent(request.eventId)
    effectiveRequest = {
      ...request,
      dataSnapshotVersion: [request.dataSnapshotVersion?.trim(), `nfl-context:${contextSnapshot.revision}`]
        .filter(Boolean)
        .join("|"),
    }
  }
  const explicitSnapshotVersion = effectiveRequest.dataSnapshotVersion?.trim()
  if (explicitSnapshotVersion) {
    const previous = eventSnapshotVersions.get(effectiveRequest.eventId)
    if (previous && previous !== explicitSnapshotVersion) invalidateFrozenForecastForEvent(effectiveRequest.eventId)
    eventSnapshotVersions.set(effectiveRequest.eventId, explicitSnapshotVersion)
    while (eventSnapshotVersions.size > MAX_FROZEN_FORECAST_CACHE) {
      const oldest = eventSnapshotVersions.keys().next().value
      if (!oldest) break
      eventSnapshotVersions.delete(oldest)
    }
  }
  const key = frozenForecastSnapshotKey(effectiveRequest)
  const now = Date.now()
  pruneFrozenForecastCache(now)
  const cached = frozenForecastCache.get(key)
  if (cached && cached.expiresAt > now) return cached.forecast
  const running = frozenForecastLoads.get(key)
  if (running) return awaitForecastForCaller(running, options.signal)

  const load = withFrozenForecastSnapshotLock(key, async () => {
    const durableSnapshot = await loadFrozenForecastSnapshot(key)
    if (durableSnapshot) return durableSnapshot

    const forecast = await calculateServerForecastUncached(effectiveRequest)
    await persistFrozenForecastSnapshot({
      snapshotKey: key,
      eventId: effectiveRequest.eventId,
      sportProfile: profile.id,
      modelVersion: profile.forecastModel.modelVersion,
      forecast,
      expiresAt: new Date(Date.now() + frozenForecastCacheTtlMs(effectiveRequest.startTime)),
    })
    return forecast
  }).then((forecast) => {
    frozenForecastCache.set(key, {
      forecast,
      expiresAt: Date.now() + frozenForecastCacheTtlMs(effectiveRequest.startTime),
    })
    pruneFrozenForecastCache()
    return forecast
  }).finally(() => {
    if (frozenForecastLoads.get(key) === load) frozenForecastLoads.delete(key)
  })
  frozenForecastLoads.set(key, load)
  return awaitForecastForCaller(load, options.signal)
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
  const sportsDbLoads = new Map<string, Promise<UnknownRecord[]>>()
  const sportsDbEventsFor = (date: string) => {
    const existing = sportsDbLoads.get(date)
    if (existing) return existing
    const load = fetchTheSportsDbCompletedEvents("Soccer", date)
    sportsDbLoads.set(date, load)
    return load
  }

  // A small provider batch gives overdue forecasts a chance to catch up.
  // Provider identity is persisted with the snapshot: an ID from TheSportsDB
  // must never be interpreted as an API-Football fixture (or vice versa).
  for (let index = 0; index < pending.length; index += 4) {
    const results = await Promise.all(pending.slice(index, index + 4).map(async (forecast) => {
      try {
        if (forecast.fixtureProvider === "API-Football") {
          if (!forecast.providerFixtureId) return null
          const response = await fetchApiFootball(`/fixtures?id=${encodeURIComponent(forecast.providerFixtureId)}`)
          const finished = settledApiFootballFixture(apiFootballRows(response), {
            providerFixtureId: forecast.providerFixtureId,
            homeTeam: forecast.homeTeam,
            awayTeam: forecast.awayTeam,
            leagueId: forecast.leagueId,
            kickoffAt: forecast.kickoffAt,
          })
          if (!finished) return null
          await recordModelResult({
            eventId: forecast.eventId,
            providerFixtureId: forecast.providerFixtureId,
            sport: "football",
            homeScore: finished.homeGoals,
            awayScore: finished.awayGoals,
            completedAt: new Date(finished.kickoffAt),
            sourcePayload: finished,
            modelVersion: forecast.modelVersion,
            leagueId: forecast.leagueId,
            rebuildMetrics: false,
          })
        } else if (forecast.fixtureProvider === "TheSportsDB") {
          const pages = await Promise.all(adjacentUtcDates(forecast.kickoffAt).map(sportsDbEventsFor))
          const finished = settledTheSportsDbEvent(pages.flat(), {
            providerFixtureId: forecast.providerFixtureId,
            sport: "football",
            home: forecast.homeTeam,
            away: forecast.awayTeam,
            leagueId: forecast.leagueId,
            kickoffAt: forecast.kickoffAt,
          })
          if (!finished) return null
          await recordModelResult({
            eventId: forecast.eventId,
            providerFixtureId: typeof finished.payload.idEvent === "string"
              ? finished.payload.idEvent
              : forecast.providerFixtureId ?? undefined,
            sport: "football",
            homeScore: finished.homeScore,
            awayScore: finished.awayScore,
            outcome: finished.outcome,
            completedAt: forecast.kickoffAt,
            sourcePayload: finished.payload,
            modelVersion: forecast.modelVersion,
            leagueId: forecast.leagueId,
            rebuildMetrics: false,
          })
        } else {
          // Legacy rows are backfilled by migration 0018. Any unexpected
          // provider remains pending rather than risking a cross-provider ID.
          return null
        }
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

function settledApiFootballFixture(
  rows: readonly UnknownRecord[],
  forecast: {
    providerFixtureId: string
    homeTeam: string
    awayTeam: string
    leagueId: string | null
    kickoffAt: Date
  },
): HistoricalFootballMatch | null {
  const exact = rows
    .map(historicalFixture)
    .find((fixture): fixture is HistoricalFootballMatch => fixture?.id === forecast.providerFixtureId)
  if (!exact) return null
  if (normalized(exact.homeTeamName) !== normalized(forecast.homeTeam)) return null
  if (normalized(exact.awayTeamName) !== normalized(forecast.awayTeam)) return null
  const fixtureStart = Date.parse(exact.kickoffAt)
  const targetStart = forecast.kickoffAt.getTime()
  if (!Number.isFinite(fixtureStart) || !Number.isFinite(targetStart) || Math.abs(fixtureStart - targetStart) > 12 * 60 * 60_000) return null
  const targetLeague = canonicalLeagueName(forecast.leagueId)
  const providerLeague = canonicalLeagueName(exact.leagueId)
  if (targetLeague && (!providerLeague || providerLeague !== targetLeague)) return null
  return exact
}

function theSportsDbSportName(sport: string): string | null {
  if (sport === "basketball") return "Basketball"
  if (sport === "american-football" || sport === "nfl-preseason") return "American Football"
  if (sport === "hockey") return "Ice Hockey"
  if (sport === "baseball") return "Baseball"
  if (sport.startsWith("cricket-")) return "Cricket"
  if (sport === "rugby") return "Rugby"
  if (sport === "volleyball") return "Volleyball"
  if (sport === "handball") return "Handball"
  if (sport === "tennis") return "Tennis"
  return null
}

function terminalTheSportsDbEvent(event: UnknownRecord): boolean {
  const status = normalized(event.strStatus ?? event.strProgress ?? event.strResult)
  return /^(?:ft|aet|ap|final|finished|completed|ended)$|match finished|after extra time|after penalties|\bwon by\b|\bmatch drawn\b/u.test(status)
}

function settledEventBelongsToSport(event: UnknownRecord, sport: string): boolean {
  if (sport !== "american-football" && sport !== "nfl-preseason" && !sport.startsWith("cricket-")) return true
  const competition = [event.strLeague, event.strEvent, event.strDescription, event.strSeason]
    .filter((value) => typeof value === "string" && value.trim())
    .join(" ")
  const isPreseason = /pre[ -]?season|exhibition/iu.test(competition)
    ? true
    : /regular season|post[ -]?season|playoffs?|wild card|divisional|conference championship|super bowl/iu.test(competition)
      ? false
      : undefined
  return historicalSourcePayloadBelongsToSport({ competition, isPreseason }, sport)
}

function canonicalLeagueName(value: unknown): string {
  const league = normalized(value)
  const aliases: Record<string, string> = {
    "english premier league": "premier league",
    "national basketball association": "nba",
    "women s national basketball association": "wnba",
    "national hockey league": "nhl",
    "major league baseball": "mlb",
    "national football league": "nfl",
  }
  return aliases[league] ?? league
}

function adjacentUtcDates(value: Date): string[] {
  return [-1, 0, 1].map((offset) => {
    const date = new Date(value.getTime() + offset * 86_400_000)
    return date.toISOString().slice(0, 10)
  })
}

async function fetchTheSportsDbCompletedEvents(sport: string, date: string): Promise<UnknownRecord[]> {
  try {
    const response = await fetch(
      theSportsDbV1Url(`/eventsday.php?d=${encodeURIComponent(date)}&s=${encodeURIComponent(sport)}`),
      { cache: "no-store", signal: AbortSignal.timeout(serviceTimeoutMs) },
    )
    if (!response.ok) return []
    const events = asRecord(await response.json()).events
    return Array.isArray(events)
      ? events.filter((event): event is UnknownRecord => Boolean(event && typeof event === "object" && !Array.isArray(event)))
      : []
  } catch {
    return []
  }
}

function settledTheSportsDbEvent(
  events: readonly UnknownRecord[],
  forecast: {
    providerFixtureId: string | null
    sport: string
    home: string
    away: string
    leagueId: string | null
    kickoffAt: Date
  },
): { homeScore: number; awayScore: number; outcome: HistoricalMatchOutcome; payload: UnknownRecord } | null {
  const providerId = forecast.providerFixtureId?.trim()
  const providerTimestamp = (event: UnknownRecord): number => {
    const timestamp = typeof event.strTimestamp === "string" ? Date.parse(event.strTimestamp) : Number.NaN
    if (Number.isFinite(timestamp)) return timestamp
    const date = typeof event.dateEvent === "string" ? event.dateEvent : ""
    const time = typeof event.strTime === "string" && event.strTime.trim() ? event.strTime.trim() : "12:00:00"
    return date ? Date.parse(`${date}T${time.replace(/Z$/u, "")}Z`) : Number.NaN
  }
  const scoreFor = (event: UnknownRecord) => {
    if (!terminalTheSportsDbEvent(event) || !settledEventBelongsToSport(event, forecast.sport)) return null
    if (forecast.sport.startsWith("cricket-") && isTheSportsDbNoResult(event)) return null
    const homeScore = finiteNumber(event.intHomeScore)
    const awayScore = finiteNumber(event.intAwayScore)
    if (homeScore === null || awayScore === null) return null
    const authoritativeCricketOutcome = forecast.sport.startsWith("cricket-")
      ? theSportsDbCricketOutcome(event)
      : null
    if (forecast.sport === "cricket-test" && authoritativeCricketOutcome === null) return null
    const outcome = authoritativeCricketOutcome
      ?? (homeScore > awayScore ? "home" : homeScore < awayScore ? "away" : "draw")
    return { homeScore, awayScore, outcome, payload: event }
  }

  if (providerId) {
    const exact = events.find((event) => String(event.idEvent ?? "") === providerId)
    // Once a provider identity is persisted, never substitute a same-team
    // game. A missing/live exact event remains pending until that event is
    // terminal.
    if (!exact) return null
    if (normalized(exact.strHomeTeam) !== normalized(forecast.home) || normalized(exact.strAwayTeam) !== normalized(forecast.away)) return null
    const exactStart = providerTimestamp(exact)
    const targetStart = forecast.kickoffAt.getTime()
    if (!Number.isFinite(exactStart) || !Number.isFinite(targetStart) || Math.abs(exactStart - targetStart) > 12 * 60 * 60_000) return null
    const targetLeague = canonicalLeagueName(forecast.leagueId)
    const providerLeague = canonicalLeagueName(exact.strLeague)
    if (targetLeague && (!providerLeague || providerLeague !== targetLeague)) return null
    return scoreFor(exact)
  }

  const targetStart = forecast.kickoffAt.getTime()
  const targetLeague = normalized(forecast.leagueId)
  const candidates = events.flatMap((event) => {
    // Calibration must fail closed on ambiguous identity. Fuzzy partial team
    // names can silently match consecutive fixtures or similarly named clubs.
    if (normalized(event.strHomeTeam) !== normalized(forecast.home) || normalized(event.strAwayTeam) !== normalized(forecast.away)) return []
    const score = scoreFor(event)
    const start = providerTimestamp(event)
    if (!score || !Number.isFinite(start) || !Number.isFinite(targetStart)) return []
    const distanceMs = Math.abs(start - targetStart)
    if (distanceMs > 12 * 60 * 60_000) return []
    const providerLeague = canonicalLeagueName(event.strLeague)
    const leagueMatches = !targetLeague || Boolean(providerLeague && canonicalLeagueName(targetLeague) === providerLeague)
    if (!leagueMatches) return []
    return [{ ...score, distanceMs, leagueMatches }]
  })
  const uniqueCandidates = [...new Map(candidates.map((candidate) => [
    String(candidate.payload.idEvent ?? `${candidate.payload.strTimestamp}:${candidate.payload.strHomeTeam}:${candidate.payload.strAwayTeam}`),
    candidate,
  ])).values()]
  uniqueCandidates.sort((left, right) => Number(right.leagueMatches) - Number(left.leagueMatches) || left.distanceMs - right.distanceMs)
  const best = uniqueCandidates[0]
  const second = uniqueCandidates[1]
  // When two same-team events are equally plausible, recording no result is
  // safer than poisoning calibration with the wrong game.
  if (!best || (second && best.leagueMatches === second.leagueMatches && Math.abs(best.distanceMs - second.distanceMs) < 5 * 60_000)) return null
  return { homeScore: best.homeScore, awayScore: best.awayScore, outcome: best.outcome, payload: best.payload }
}

/**
 * Settles non-football snapshots from TheSportsDB results. The Odds API is not
 * queried here, so bookmaker data cannot become a calibration or training
 * target. Provider/date requests are shared across the batch.
 */
export async function settleExpiredSportForecasts(limit = 40): Promise<{ checked: number; settled: number }> {
  const pending = await listPendingSportForecasts(limit)
  const eventLoads = new Map<string, Promise<UnknownRecord[]>>()
  const leagueScopes = new Map<string, { modelVersion: string; sport: string; leagueId: string | null }>()
  const globalScopes = new Map<string, { modelVersion: string; sport: string }>()
  let settled = 0

  const eventsFor = (sport: string, date: string) => {
    const key = `${sport}:${date}`
    const existing = eventLoads.get(key)
    if (existing) return existing
    const load = fetchTheSportsDbCompletedEvents(sport, date)
    eventLoads.set(key, load)
    return load
  }

  for (let index = 0; index < pending.length; index += 6) {
    const batch = pending.slice(index, index + 6)
    const results = await Promise.all(batch.map(async (forecast) => {
      const providerSport = theSportsDbSportName(forecast.sport)
      if (!providerSport) return false
      const pages = await Promise.all(adjacentUtcDates(forecast.kickoffAt).map((date) => eventsFor(providerSport, date)))
      const result = settledTheSportsDbEvent(pages.flat(), {
        providerFixtureId: forecast.providerFixtureId ?? null,
        sport: forecast.sport,
        home: forecast.homeTeam,
        away: forecast.awayTeam,
        leagueId: forecast.leagueId,
        kickoffAt: forecast.kickoffAt,
      })
      if (!result) return false
      await recordModelResult({
        eventId: forecast.eventId,
        providerFixtureId: typeof result.payload.idEvent === "string" ? result.payload.idEvent : undefined,
        sport: forecast.sport,
        homeScore: result.homeScore,
        awayScore: result.awayScore,
        outcome: result.outcome,
        completedAt: forecast.kickoffAt,
        sourcePayload: result.payload,
        modelVersion: forecast.modelVersion,
        leagueId: forecast.leagueId,
        rebuildMetrics: false,
      })
      const globalKey = `${forecast.modelVersion}:${forecast.sport}`
      globalScopes.set(globalKey, { modelVersion: forecast.modelVersion, sport: forecast.sport })
      if (forecast.leagueId) {
        leagueScopes.set(`${globalKey}:${forecast.leagueId}`, {
          modelVersion: forecast.modelVersion,
          sport: forecast.sport,
          leagueId: forecast.leagueId,
        })
      }
      return true
    }))
    settled += results.filter(Boolean).length
  }

  for (const scope of leagueScopes.values()) await rebuildModelMetrics(scope)
  for (const scope of globalScopes.values()) await rebuildModelMetrics(scope)
  return { checked: pending.length, settled }
}
