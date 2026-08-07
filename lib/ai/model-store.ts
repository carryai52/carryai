import { and, asc, desc, eq, isNull, lt, or } from "drizzle-orm"
import { db } from "../db"
import {
  historicalMatches,
  modelHistoryImports,
  modelForecasts,
  modelMetrics,
  modelVersions,
  matchResults,
  preMatchFeatures,
  teamRatings,
} from "../db/schema"
import type { AiCarryForecast, HistoricalFootballMatch, NflPreseasonForecast, StatisticalFootballForecast } from "./forecast-engine"
import { applyTemperatureCalibration, calculateCalibrationMetrics } from "./model-calibration"

function safeDate(value: string, fallback = new Date()): Date {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed) : fallback
}

function modelRecordId(eventId: string, version: string): string {
  return `${version}:${eventId}`.slice(0, 480)
}

function isFootballForecast(forecast: AiCarryForecast): forecast is StatisticalFootballForecast {
  return forecast.formulaVersion === "AiCarry Statistical Football Model v2"
}

function isNflPreseasonForecast(forecast: AiCarryForecast): forecast is NflPreseasonForecast {
  return forecast.formulaVersion === "AiCarry NFL Preseason Model v1"
}

async function upsertHistoricalMatches(
  tx: Pick<typeof db, "insert">,
  history: HistoricalFootballMatch[],
  sport: string,
  now: Date,
): Promise<void> {
  for (const match of history) {
    if (!match.id || !Number.isFinite(Date.parse(match.kickoffAt))) continue
    const provider = match.provider || (sport === "football" ? "API-Football" : "TheSportsDB")
    const id = `${provider}:${match.id}`
    await tx
      .insert(historicalMatches)
      .values({
        id,
        provider,
        providerFixtureId: match.id,
        sport,
        leagueId: match.leagueId === null || match.leagueId === undefined ? null : String(match.leagueId),
        season: match.season ?? null,
        kickoffAt: safeDate(match.kickoffAt),
        homeTeamId: match.homeTeamId,
        homeTeamName: match.homeTeamName || match.homeTeamId,
        awayTeamId: match.awayTeamId,
        awayTeamName: match.awayTeamName || match.awayTeamId,
        homeScore: match.homeGoals,
        awayScore: match.awayGoals,
        status: match.status || "finished",
        sourcePayload: match,
        knownAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: historicalMatches.id,
        set: {
          homeScore: match.homeGoals,
          awayScore: match.awayGoals,
          status: match.status || "finished",
          sourcePayload: match,
          knownAt: now,
          updatedAt: now,
        },
      })
  }
}

/** Stores provider fixtures without creating a forecast, used by the season importer. */
export async function persistHistoricalMatches(input: {
  sport: string
  history: HistoricalFootballMatch[]
}): Promise<void> {
  const now = new Date()
  await db.transaction((tx) => upsertHistoricalMatches(tx, input.history, input.sport, now))
}

export interface HistoryImportProgress {
  nextPage: number
  totalPages: number | null
  importedMatches: number
  completedAt: Date | null
}

function historyImportId(input: { sport: string; leagueId: string; season: number }): string {
  return `${input.sport}:${input.leagueId}:${input.season}`
}

/** Reads the durable page cursor for one configured provider season. */
export async function getHistoryImportProgress(input: {
  sport: string
  leagueId: string
  season: number
}): Promise<HistoryImportProgress | null> {
  const [row] = await db
    .select({
      nextPage: modelHistoryImports.nextPage,
      totalPages: modelHistoryImports.totalPages,
      importedMatches: modelHistoryImports.importedMatches,
      completedAt: modelHistoryImports.completedAt,
    })
    .from(modelHistoryImports)
    .where(eq(modelHistoryImports.id, historyImportId(input)))
    .limit(1)
  return row ?? null
}

/**
 * Saves import progress after every provider page.  Keeping a cursor rather
 * than a guessed match threshold prevents small or partially played seasons
 * from being fetched forever.
 */
export async function saveHistoryImportProgress(input: {
  sport: string
  leagueId: string
  season: number
  nextPage: number
  totalPages: number | null
  importedMatches: number
  completedAt: Date | null
  lastError?: string | null
}): Promise<void> {
  const now = new Date()
  await db
    .insert(modelHistoryImports)
    .values({
      id: historyImportId(input),
      sport: input.sport,
      leagueId: input.leagueId,
      season: input.season,
      nextPage: input.nextPage,
      totalPages: input.totalPages,
      importedMatches: input.importedMatches,
      completedAt: input.completedAt,
      lastAttemptAt: now,
      lastError: input.lastError ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: modelHistoryImports.id,
      set: {
        nextPage: input.nextPage,
        totalPages: input.totalPages,
        importedMatches: input.importedMatches,
        completedAt: input.completedAt,
        lastAttemptAt: now,
        lastError: input.lastError ?? null,
        updatedAt: now,
      },
    })
}

/**
 * Reads the durable historical cache before hitting a live provider. The cache
 * contains finished fixtures only, so this never leaks post-kickoff data into
 * an earlier forecast.
 */
export async function loadHistoricalMatchesForTeams(input: {
  sport: string
  homeTeamId: string
  awayTeamId: string
  before: Date
  limit?: number
}): Promise<HistoricalFootballMatch[]> {
  const limit = Math.min(Math.max(input.limit ?? 500, 20), 2_000)
  const rows = await db
    .select({
      id: historicalMatches.providerFixtureId,
      kickoffAt: historicalMatches.kickoffAt,
      homeTeamId: historicalMatches.homeTeamId,
      awayTeamId: historicalMatches.awayTeamId,
      homeTeamName: historicalMatches.homeTeamName,
      awayTeamName: historicalMatches.awayTeamName,
      homeGoals: historicalMatches.homeScore,
      awayGoals: historicalMatches.awayScore,
      provider: historicalMatches.provider,
      status: historicalMatches.status,
      leagueId: historicalMatches.leagueId,
      season: historicalMatches.season,
    })
    .from(historicalMatches)
    .where(and(
      eq(historicalMatches.sport, input.sport),
      lt(historicalMatches.kickoffAt, input.before),
      or(
        eq(historicalMatches.homeTeamId, input.homeTeamId),
        eq(historicalMatches.awayTeamId, input.homeTeamId),
        eq(historicalMatches.homeTeamId, input.awayTeamId),
        eq(historicalMatches.awayTeamId, input.awayTeamId),
      ),
    ))
    .orderBy(desc(historicalMatches.kickoffAt))
    .limit(limit)

  return rows.map((row) => ({
    id: row.id,
    kickoffAt: row.kickoffAt.toISOString(),
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    homeTeamName: row.homeTeamName,
    awayTeamName: row.awayTeamName,
    homeGoals: row.homeGoals,
    awayGoals: row.awayGoals,
    provider: row.provider,
    status: row.status,
    leagueId: row.leagueId,
    season: row.season,
  }))
}

export interface PendingFootballForecast {
  eventId: string
  modelVersion: string
  providerFixtureId: string
  leagueId: string | null
}

/** Lists completed-candidate forecasts which still need their actual result. */
export async function listPendingFootballForecasts(limit = 20): Promise<PendingFootballForecast[]> {
  const rows = await db
    .select({
      eventId: modelForecasts.eventId,
      modelVersion: modelForecasts.modelVersion,
      leagueId: modelForecasts.leagueId,
      providerFixtureId: preMatchFeatures.providerFixtureId,
    })
    .from(modelForecasts)
    .innerJoin(preMatchFeatures, eq(modelForecasts.preMatchFeatureId, preMatchFeatures.id))
    .where(and(
      eq(modelForecasts.sport, "football"),
      isNull(modelForecasts.settledAt),
      lt(modelForecasts.kickoffAt, new Date(Date.now() - 90 * 60_000)),
    ))
    .orderBy(asc(modelForecasts.kickoffAt))
    .limit(Math.min(Math.max(limit, 1), 100))

  return rows.flatMap((row) => row.providerFixtureId
    ? [{
        eventId: row.eventId,
        modelVersion: row.modelVersion,
        providerFixtureId: row.providerFixtureId,
        leagueId: row.leagueId,
      }]
    : [])
}

/**
 * Persists the source snapshot that existed before kick-off together with the
 * frozen forecast. A storage failure must never fabricate or alter a result,
 * so the caller can safely record it in the background.
 */
export async function persistStatisticalForecast(input: {
  forecast: AiCarryForecast
  history: HistoricalFootballMatch[]
  providerFixtureId?: string
  leagueId?: string | null
  sport: string
  kickoffAt?: string
}): Promise<void> {
  const { forecast } = input
  const now = new Date()
  const preMatchFeatureId = modelRecordId(forecast.eventId, forecast.formulaVersion)
  const sources = isFootballForecast(forecast) ? forecast.features.sources : forecast.features.sources
  const kickoffAt = isFootballForecast(forecast)
    ? safeDate(forecast.features.kickoffAt)
    : safeDate(input.kickoffAt ?? "", now)

  await db.transaction(async (tx) => {
    await upsertHistoricalMatches(tx, input.history, input.sport, now)

    const featurePayload = isFootballForecast(forecast) ? forecast.features : forecast.features
    await tx
      .insert(preMatchFeatures)
      .values({
        id: preMatchFeatureId,
        eventId: forecast.eventId,
        providerFixtureId: input.providerFixtureId ?? null,
        sport: input.sport,
        leagueId: input.leagueId ?? null,
        modelVersion: forecast.formulaVersion,
        kickoffAt,
        features: featurePayload,
        sourceSnapshot: { sources, historyMatchCount: input.history.length },
      })
      .onConflictDoUpdate({
        target: [preMatchFeatures.eventId, preMatchFeatures.modelVersion],
        set: {
          providerFixtureId: input.providerFixtureId ?? null,
          leagueId: input.leagueId ?? null,
          kickoffAt,
          features: featurePayload,
          sourceSnapshot: { sources, historyMatchCount: input.history.length },
          calculatedAt: now,
        },
      })

    await tx
      .insert(modelForecasts)
      .values({
        id: preMatchFeatureId,
        eventId: forecast.eventId,
        preMatchFeatureId,
        sport: input.sport,
        leagueId: input.leagueId ?? null,
        modelVersion: forecast.formulaVersion,
        homeTeam: forecast.home,
        awayTeam: forecast.away,
        kickoffAt,
        probabilities: forecast.probabilities,
        expectedGoals: isFootballForecast(forecast) ? forecast.expectedGoals : null,
      })
      .onConflictDoUpdate({
        target: [modelForecasts.eventId, modelForecasts.modelVersion],
        set: {
          preMatchFeatureId,
          leagueId: input.leagueId ?? null,
          probabilities: forecast.probabilities,
          expectedGoals: isFootballForecast(forecast) ? forecast.expectedGoals : null,
        },
      })

    await tx
      .insert(modelVersions)
      .values({
        id: forecast.formulaVersion,
        sport: input.sport,
        status: "active",
        parameters: isFootballForecast(forecast)
          ? { engine: "elo-poisson", maxGoals: 10, expectedGoals: true }
          : isNflPreseasonForecast(forecast)
            ? { engine: "nfl-preseason-signals", expectedGoals: false }
          : { engine: "elo-rating", expectedGoals: false },
        activatedAt: now,
      })
      .onConflictDoNothing()

    if (isFootballForecast(forecast)) {
      const scopeLeague = input.leagueId ?? "global"
      const season = 0
      for (const [teamId, metrics] of [
        [forecast.features.home.id, forecast.features.homeMetrics],
        [forecast.features.away.id, forecast.features.awayMetrics],
      ] as const) {
        await tx
          .insert(teamRatings)
          .values({
            teamId,
            sport: "football",
            leagueId: scopeLeague,
            season,
            modelVersion: forecast.formulaVersion,
            elo: metrics.elo,
            attackRating: metrics.attackStrength,
            defenceRating: metrics.defenceWeakness,
            matchesPlayed: Math.round(metrics.weightedMatches),
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [teamRatings.modelVersion, teamRatings.teamId, teamRatings.sport, teamRatings.leagueId, teamRatings.season],
            set: {
              elo: metrics.elo,
              attackRating: metrics.attackStrength,
              defenceRating: metrics.defenceWeakness,
              matchesPlayed: Math.round(metrics.weightedMatches),
              updatedAt: now,
            },
          })
      }
    }
  })
}

function outcomeLabel(
  probabilities: Record<string, unknown>,
  homeTeam: string,
  awayTeam: string,
  homeScore: number,
  awayScore: number,
): string | null {
  if (homeScore > awayScore) return homeTeam
  if (homeScore < awayScore) return awayTeam
  return Object.keys(probabilities).find((label) => label.trim().toLocaleLowerCase("en") === "draw") ?? null
}

function asProbabilities(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])),
  )
}

/** Save an actual result, then rebuild honest calibration metrics from settled forecasts only. */
export async function recordModelResult(input: {
  eventId: string
  providerFixtureId?: string
  sport: string
  homeScore: number
  awayScore: number
  completedAt: Date
  sourcePayload: unknown
  modelVersion: string
  leagueId?: string | null
  rebuildMetrics?: boolean
}): Promise<void> {
  const outcome = input.homeScore > input.awayScore ? "home" : input.homeScore < input.awayScore ? "away" : "draw"
  await db.transaction(async (tx) => {
    await tx
      .insert(matchResults)
      .values({
        eventId: input.eventId,
        providerFixtureId: input.providerFixtureId ?? null,
        sport: input.sport,
        homeScore: input.homeScore,
        awayScore: input.awayScore,
        outcome,
        completedAt: input.completedAt,
        sourcePayload: input.sourcePayload,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: matchResults.eventId,
        set: {
          providerFixtureId: input.providerFixtureId ?? null,
          homeScore: input.homeScore,
          awayScore: input.awayScore,
          outcome,
          completedAt: input.completedAt,
          sourcePayload: input.sourcePayload,
          updatedAt: new Date(),
        },
      })
    await tx
      .update(modelForecasts)
      .set({ settledAt: new Date() })
      .where(and(eq(modelForecasts.eventId, input.eventId), eq(modelForecasts.modelVersion, input.modelVersion)))
  })

  if (input.rebuildMetrics === false) return

  await rebuildModelMetrics({
    modelVersion: input.modelVersion,
    sport: input.sport,
    leagueId: input.leagueId,
  })
  // Keep a cross-league baseline as well. A new league should not pretend it
  // has calibrated probabilities until it has enough settled examples of its own.
  if (input.leagueId) {
    await rebuildModelMetrics({
      modelVersion: input.modelVersion,
      sport: input.sport,
    })
  }
}

export async function rebuildModelMetrics(input: {
  modelVersion: string
  sport: string
  leagueId?: string | null
}): Promise<void> {
  const leagueCondition = input.leagueId
    ? eq(modelForecasts.leagueId, input.leagueId)
    : undefined
  const rows = await db
    .select({
      probabilities: modelForecasts.probabilities,
      homeTeam: modelForecasts.homeTeam,
      awayTeam: modelForecasts.awayTeam,
      homeScore: matchResults.homeScore,
      awayScore: matchResults.awayScore,
    })
    .from(modelForecasts)
    .innerJoin(matchResults, eq(matchResults.eventId, modelForecasts.eventId))
    .where(and(
      eq(modelForecasts.modelVersion, input.modelVersion),
      eq(modelForecasts.sport, input.sport),
      ...(leagueCondition ? [leagueCondition] : []),
    ))
    .limit(5_000)
  const samples = rows.flatMap((row) => {
    const probabilities = asProbabilities(row.probabilities)
    const actualOutcome = outcomeLabel(probabilities, row.homeTeam, row.awayTeam, row.homeScore, row.awayScore)
    return actualOutcome ? [{ probabilities, actualOutcome }] : []
  })
  const metrics = calculateCalibrationMetrics(samples)
  const scopeLeague = input.leagueId ?? "global"
  await db
    .insert(modelMetrics)
    .values({
      modelVersion: input.modelVersion,
      sport: input.sport,
      leagueId: scopeLeague,
      sampleSize: metrics.sampleSize,
      logLoss: metrics.logLoss,
      brierScore: metrics.brierScore,
      calibrationError: metrics.calibrationError,
      temperature: metrics.temperature,
      calibration: metrics.calibration,
      calculatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [modelMetrics.modelVersion, modelMetrics.sport, modelMetrics.leagueId],
      set: {
        sampleSize: metrics.sampleSize,
        logLoss: metrics.logLoss,
        brierScore: metrics.brierScore,
        calibrationError: metrics.calibrationError,
        temperature: metrics.temperature,
        calibration: metrics.calibration,
        calculatedAt: new Date(),
      },
    })
}

export async function calibratedProbabilities(input: {
  modelVersion: string
  sport: string
  leagueId?: string | null
  probabilities: Record<string, number>
}): Promise<Record<string, number>> {
  const scopeLeague = input.leagueId ?? "global"
  const metrics = await db
    .select({ leagueId: modelMetrics.leagueId, sampleSize: modelMetrics.sampleSize, temperature: modelMetrics.temperature })
    .from(modelMetrics)
    .where(and(
      eq(modelMetrics.modelVersion, input.modelVersion),
      eq(modelMetrics.sport, input.sport),
      input.leagueId
        ? or(eq(modelMetrics.leagueId, scopeLeague), eq(modelMetrics.leagueId, "global"))
        : eq(modelMetrics.leagueId, "global"),
    ))
    .limit(2)
  const exactMetric = metrics.find((candidate) => candidate.leagueId === scopeLeague)
  const globalMetric = metrics.find((candidate) => candidate.leagueId === "global")
  const metric = input.leagueId
    ? exactMetric && exactMetric.sampleSize >= 100 ? exactMetric : globalMetric ?? exactMetric
    : globalMetric
  if (!metric || metric.sampleSize < 100 || metric.temperature === null) return input.probabilities
  return applyTemperatureCalibration(input.probabilities, metric.temperature)
}
