import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm"
import { db, forecastLockPool } from "../db"
import {
  forecastSnapshots,
  historicalMatches,
  modelHistoryImports,
  modelForecasts,
  modelMetrics,
  modelVersions,
  matchResults,
  preMatchFeatures,
  teamRatings,
} from "../db/schema"
import {
  isAiCarryForecast,
  NFL_PRESEASON_MODEL_VERSION,
  type AiCarryForecast,
  type HistoricalFootballMatch,
  type NflPreseasonForecast,
  type StatisticalFootballForecast,
} from "./forecast-engine"
import { STATISTICAL_FOOTBALL_MODEL_VERSION } from "./football-model"
import { applyTemperatureCalibration, calculateCalibrationMetrics } from "./model-calibration"
import { chronologicalEvaluationSplit, evaluateForecastSamples, promotionDecision } from "./model-evaluation"
import { canonicalSportForHistoricalMatch } from "./sport-history-classification"

// Deliberately pinned serving baselines. Bumping an implementation constant
// must not silently activate an unevaluated model; a new version is a DB
// candidate until the promotion gate marks it active.
export const BASELINE_MODEL_VERSIONS = new Set<string>([
  "AiCarry Statistical Football Model v3",
  "AiCarry NFL Preseason Model v2",
  "AiCarry Basketball Margin Model v1",
  "AiCarry NFL Regular Margin Model v1",
  "AiCarry Hockey Goal Distribution Model v1",
  "AiCarry Baseball Run Distribution Model v1",
  "AiCarry Cricket T20 Form Model v1",
  "AiCarry Cricket ODI Form Model v1",
  "AiCarry Cricket Test Outcome Model v1",
  "AiCarry Rugby Margin Model v1",
  "AiCarry Volleyball Set Model v1",
  "AiCarry Handball Goal Model v1",
  "AiCarry Tennis Player Model v1",
  "AiCarry Esports Series Form Model v1",
])

export function isBaselineModelVersion(modelVersion: string): boolean {
  return BASELINE_MODEL_VERSIONS.has(modelVersion)
}

function safeDate(value: string, fallback = new Date()): Date {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed) : fallback
}

function storedOutcome(value: unknown): "home" | "draw" | "away" | undefined {
  return value === "home" || value === "draw" || value === "away" ? value : undefined
}

function modelRecordId(eventId: string, version: string): string {
  return `${version}:${eventId}`.slice(0, 480)
}

export async function loadFrozenForecastSnapshot(snapshotKey: string): Promise<AiCarryForecast | null> {
  const row = (await db
    .select({ forecastPayload: forecastSnapshots.forecastPayload })
    .from(forecastSnapshots)
    .where(and(
      eq(forecastSnapshots.snapshotKey, snapshotKey),
      gt(forecastSnapshots.expiresAt, new Date()),
    ))
    .limit(1))[0]
  return isAiCarryForecast(row?.forecastPayload) ? row.forecastPayload : null
}

export async function persistFrozenForecastSnapshot(input: {
  snapshotKey: string
  eventId: string
  sportProfile: string
  modelVersion: string
  forecast: AiCarryForecast
  expiresAt: Date
}): Promise<void> {
  await db.delete(forecastSnapshots).where(lt(forecastSnapshots.expiresAt, new Date()))
  await db
    .insert(forecastSnapshots)
    .values({
      snapshotKey: input.snapshotKey,
      eventId: input.eventId,
      sportProfile: input.sportProfile,
      modelVersion: input.modelVersion,
      forecastPayload: input.forecast,
      expiresAt: input.expiresAt,
    })
    // The first writer owns this immutable data snapshot. A later request may
    // read it, but must never replace its probability vector.
    .onConflictDoNothing()
}

/**
 * Serializes one snapshot calculation across all Vercel instances. PostgreSQL
 * advisory locks are session-scoped, so acquire and release them on the same
 * checked-out client while the durable cache is checked and populated.
 */
export async function withFrozenForecastSnapshotLock<T>(
  snapshotKey: string,
  task: () => Promise<T>,
): Promise<T> {
  const client = await forecastLockPool.connect()
  let locked = false
  let discardClient = false
  try {
    // A dead serverless request must not leave another invocation waiting on
    // the session lock forever. This timeout applies only to statements on the
    // dedicated lock connection; forecast work uses the normal DB pool.
    await client.query("SET statement_timeout = '15000ms'")
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [snapshotKey])
    locked = true
    await client.query("SET statement_timeout = 0")
    return await task()
  } catch (error) {
    discardClient = true
    throw error
  } finally {
    try {
      if (locked) {
        await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [snapshotKey])
      }
    } catch (error) {
      discardClient = true
      console.warn("[aicarry] Unable to release frozen forecast advisory lock cleanly:", error)
    } finally {
      // Destroy a connection whose lock/unlock statement failed; returning it
      // to the two-client coordination pool could leak a lock or exhaust it.
      client.release(discardClient)
    }
  }
}

function isFootballForecast(forecast: AiCarryForecast): forecast is StatisticalFootballForecast {
  return forecast.formulaVersion === STATISTICAL_FOOTBALL_MODEL_VERSION
}

function isNflPreseasonForecast(forecast: AiCarryForecast): forecast is NflPreseasonForecast {
  return forecast.formulaVersion === NFL_PRESEASON_MODEL_VERSION
}

async function upsertHistoricalMatches(
  tx: Pick<typeof db, "insert">,
  history: HistoricalFootballMatch[],
  sport: string,
  now: Date,
): Promise<void> {
  for (const match of history) {
    if (!match.id || !Number.isFinite(Date.parse(match.kickoffAt))) continue
    const canonicalSport = canonicalSportForHistoricalMatch(match, sport)
    if (!canonicalSport) continue
    const provider = match.provider || (canonicalSport === "football" ? "API-Football" : "TheSportsDB")
    const id = `${provider}:${match.id}`
    await tx
      .insert(historicalMatches)
      .values({
        id,
        provider,
        providerFixtureId: match.id,
        sport: canonicalSport,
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
          sport: canonicalSport,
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
      sourcePayload: historicalMatches.sourcePayload,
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

  return rows.map((row) => {
    const source = row.sourcePayload && typeof row.sourcePayload === "object" && !Array.isArray(row.sourcePayload)
      ? row.sourcePayload as Record<string, unknown>
      : {}
    const competition = typeof source.competition === "string" ? source.competition.trim() : ""
    const outcome = storedOutcome(source.outcome)
    return {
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
      ...(competition ? { competition } : {}),
      ...(typeof source.isPreseason === "boolean" ? { isPreseason: source.isPreseason } : {}),
      ...(outcome ? { outcome } : {}),
    }
  })
}

export interface HistoricalBacktestCandidate {
  providerFixtureId: string
  kickoffAt: Date
  leagueId: string | null
  homeTeamId: string
  homeTeamName: string
  awayTeamId: string
  awayTeamName: string
  homeScore: number
  awayScore: number
  outcome?: "home" | "draw" | "away"
  sourcePayload: unknown
}

/**
 * Returns imported fixtures that do not yet have a pre-match snapshot for the
 * current model. History is reconstructed strictly before each kickoff by the
 * caller, so the target result cannot leak into its own features.
 */
export async function listHistoricalBacktestCandidates(
  input: {
    sport: string
    modelVersion: string
    limit?: number
  },
): Promise<HistoricalBacktestCandidate[]> {
  const limit = input.limit ?? 200
  const rows = await db
    .select({
      providerFixtureId: historicalMatches.providerFixtureId,
      kickoffAt: historicalMatches.kickoffAt,
      leagueId: historicalMatches.leagueId,
      homeTeamId: historicalMatches.homeTeamId,
      homeTeamName: historicalMatches.homeTeamName,
      awayTeamId: historicalMatches.awayTeamId,
      awayTeamName: historicalMatches.awayTeamName,
      homeScore: historicalMatches.homeScore,
      awayScore: historicalMatches.awayScore,
      sourcePayload: historicalMatches.sourcePayload,
    })
    .from(historicalMatches)
    .leftJoin(preMatchFeatures, and(
      eq(preMatchFeatures.providerFixtureId, historicalMatches.providerFixtureId),
      eq(preMatchFeatures.modelVersion, input.modelVersion),
    ))
    .where(and(
      eq(historicalMatches.sport, input.sport),
      isNull(preMatchFeatures.id),
    ))
    .orderBy(desc(historicalMatches.kickoffAt))
    .limit(Math.min(Math.max(limit, 1), 1_000))
  return rows.map((row) => {
    const source = row.sourcePayload && typeof row.sourcePayload === "object" && !Array.isArray(row.sourcePayload)
      ? row.sourcePayload as Record<string, unknown>
      : {}
    const outcome = storedOutcome(source.outcome)
    return { ...row, ...(outcome ? { outcome } : {}) }
  })
}

export async function listHistoricalFootballBacktestCandidates(
  modelVersion: string,
  limit = 200,
): Promise<HistoricalBacktestCandidate[]> {
  return listHistoricalBacktestCandidates({ sport: "football", modelVersion, limit })
}

export interface PendingFootballForecast {
  eventId: string
  modelVersion: string
  providerFixtureId: string | null
  fixtureProvider: "API-Football" | "TheSportsDB" | null
  leagueId: string | null
  kickoffAt: Date
  homeTeam: string
  awayTeam: string
}

export interface PendingSportForecast {
  eventId: string
  modelVersion: string
  providerFixtureId?: string | null
  sport: string
  leagueId: string | null
  kickoffAt: Date
  homeTeam: string
  awayTeam: string
}

/** Non-football snapshots are settled from a sport data provider, never odds. */
export async function listPendingSportForecasts(limit = 40): Promise<PendingSportForecast[]> {
  return db
    .select({
      eventId: modelForecasts.eventId,
      modelVersion: modelForecasts.modelVersion,
      providerFixtureId: preMatchFeatures.providerFixtureId,
      sport: modelForecasts.sport,
      leagueId: modelForecasts.leagueId,
      kickoffAt: modelForecasts.kickoffAt,
      homeTeam: modelForecasts.homeTeam,
      awayTeam: modelForecasts.awayTeam,
    })
    .from(modelForecasts)
    .leftJoin(preMatchFeatures, eq(modelForecasts.preMatchFeatureId, preMatchFeatures.id))
    .where(and(
      ne(modelForecasts.sport, "football"),
      isNull(modelForecasts.settledAt),
      lt(modelForecasts.kickoffAt, new Date(Date.now() - 3 * 60 * 60_000)),
    ))
    .orderBy(asc(modelForecasts.kickoffAt))
    .limit(Math.min(Math.max(limit, 1), 100))
}

/** Lists completed-candidate forecasts which still need their actual result. */
export async function listPendingFootballForecasts(limit = 20): Promise<PendingFootballForecast[]> {
  const rows = await db
    .select({
      eventId: modelForecasts.eventId,
      modelVersion: modelForecasts.modelVersion,
      leagueId: modelForecasts.leagueId,
      providerFixtureId: preMatchFeatures.providerFixtureId,
      fixtureProvider: preMatchFeatures.fixtureProvider,
      kickoffAt: modelForecasts.kickoffAt,
      homeTeam: modelForecasts.homeTeam,
      awayTeam: modelForecasts.awayTeam,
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

  return rows.flatMap((row) => {
    const fixtureProvider = row.fixtureProvider === "API-Football" || row.fixtureProvider === "TheSportsDB"
      ? row.fixtureProvider
      : null
    if (!fixtureProvider || (fixtureProvider === "API-Football" && !row.providerFixtureId)) return []
    return [{
        eventId: row.eventId,
        modelVersion: row.modelVersion,
        providerFixtureId: row.providerFixtureId,
        fixtureProvider,
        leagueId: row.leagueId,
        kickoffAt: row.kickoffAt,
        homeTeam: row.homeTeam,
        awayTeam: row.awayTeam,
      }]
  })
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
  fixtureProvider?: "API-Football" | "TheSportsDB"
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
        fixtureProvider: input.fixtureProvider ?? null,
        sport: input.sport,
        leagueId: input.leagueId ?? null,
        modelVersion: forecast.formulaVersion,
        kickoffAt,
        features: featurePayload,
        sourceSnapshot: { sources, historyMatchCount: input.history.length, fixtureProvider: input.fixtureProvider ?? null },
      })
      .onConflictDoUpdate({
        target: [preMatchFeatures.eventId, preMatchFeatures.modelVersion],
        set: {
          providerFixtureId: input.providerFixtureId ?? null,
          fixtureProvider: input.fixtureProvider ?? null,
          leagueId: input.leagueId ?? null,
          kickoffAt,
          features: featurePayload,
          sourceSnapshot: { sources, historyMatchCount: input.history.length, fixtureProvider: input.fixtureProvider ?? null },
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
        rawProbabilities: "rawProbabilities" in forecast ? forecast.rawProbabilities : forecast.probabilities,
        calibratedProbabilities: "calibratedProbabilities" in forecast ? forecast.calibratedProbabilities : forecast.probabilities,
        calibrationVersion: "calibrationVersion" in forecast ? String(forecast.calibrationVersion) : null,
        dataSnapshotAt: "dataSnapshotAt" in forecast ? safeDate(String(forecast.dataSnapshotAt), now) : now,
        featureCoverage: forecast.coverage,
        contextCoverage: isNflPreseasonForecast(forecast) ? forecast.features.nflContextCoverage : null,
        evidenceIds: "evidenceIds" in forecast ? forecast.evidenceIds : [],
        expectedGoals: isFootballForecast(forecast) ? forecast.expectedGoals : null,
      })
      .onConflictDoUpdate({
        target: [modelForecasts.eventId, modelForecasts.modelVersion],
        set: {
          preMatchFeatureId,
          leagueId: input.leagueId ?? null,
          probabilities: forecast.probabilities,
          rawProbabilities: "rawProbabilities" in forecast ? forecast.rawProbabilities : forecast.probabilities,
          calibratedProbabilities: "calibratedProbabilities" in forecast ? forecast.calibratedProbabilities : forecast.probabilities,
          calibrationVersion: "calibrationVersion" in forecast ? String(forecast.calibrationVersion) : null,
          dataSnapshotAt: "dataSnapshotAt" in forecast ? safeDate(String(forecast.dataSnapshotAt), now) : now,
          featureCoverage: forecast.coverage,
          contextCoverage: isNflPreseasonForecast(forecast) ? forecast.features.nflContextCoverage : null,
          evidenceIds: "evidenceIds" in forecast ? forecast.evidenceIds : [],
          expectedGoals: isFootballForecast(forecast) ? forecast.expectedGoals : null,
        },
      })

    await tx
      .insert(modelVersions)
      .values({
        id: forecast.formulaVersion,
        sport: input.sport,
        status: isBaselineModelVersion(forecast.formulaVersion) ? "baseline" : "candidate",
        parameters: isFootballForecast(forecast)
          ? { engine: "elo-poisson-dixon-coles", maxGoals: 10, expectedGoals: true }
          : isNflPreseasonForecast(forecast)
            ? { engine: "nfl-preseason-signals", expectedGoals: false }
            : {
                engine: "model" in forecast.features
                  ? String(forecast.features.model)
                  : "sport-specific-model",
                expectedGoals: false,
              },
        activatedAt: isBaselineModelVersion(forecast.formulaVersion) ? now : null,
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
  stored?: "home" | "draw" | "away" | string | null,
): string | null {
  if (stored === "home") return homeTeam
  if (stored === "away") return awayTeam
  if (stored === "draw") return Object.keys(probabilities).find((label) => label.trim().toLocaleLowerCase("en") === "draw") ?? null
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
  outcome?: "home" | "draw" | "away"
  completedAt: Date
  sourcePayload: unknown
  modelVersion: string
  leagueId?: string | null
  rebuildMetrics?: boolean
}): Promise<void> {
  const outcome = input.outcome ?? (input.homeScore > input.awayScore ? "home" : input.homeScore < input.awayScore ? "away" : "draw")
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
      rawProbabilities: modelForecasts.rawProbabilities,
      homeTeam: modelForecasts.homeTeam,
      awayTeam: modelForecasts.awayTeam,
      homeScore: matchResults.homeScore,
      awayScore: matchResults.awayScore,
      outcome: matchResults.outcome,
      completedAt: matchResults.completedAt,
    })
    .from(modelForecasts)
    .innerJoin(matchResults, eq(matchResults.eventId, modelForecasts.eventId))
    .where(and(
      eq(modelForecasts.modelVersion, input.modelVersion),
      eq(modelForecasts.sport, input.sport),
      ...(leagueCondition ? [leagueCondition] : []),
    ))
    .orderBy(desc(matchResults.completedAt))
    .limit(5_000)
  const datedSamples = rows.flatMap((row) => {
    const probabilities = asProbabilities(row.rawProbabilities)
    const resolvedProbabilities = Object.keys(probabilities).length > 0
      ? probabilities
      : asProbabilities(row.probabilities)
    const actualOutcome = outcomeLabel(resolvedProbabilities, row.homeTeam, row.awayTeam, row.homeScore, row.awayScore, row.outcome)
    return actualOutcome ? [{ probabilities: resolvedProbabilities, actualOutcome, completedAt: row.completedAt.toISOString() }] : []
  }).sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt))
  const split = chronologicalEvaluationSplit(datedSamples)
  const calibrationTraining = calculateCalibrationMetrics([...split.train, ...split.validation])
  const calibratedHoldout = split.test.map((sample) => ({
    ...sample,
    probabilities: applyTemperatureCalibration(sample.probabilities, calibrationTraining.temperature),
  }))
  const evaluation = evaluateForecastSamples(calibratedHoldout)
  const metrics = {
    sampleSize: evaluation.sampleSize,
    logLoss: evaluation.logLoss,
    brierScore: evaluation.brierScore,
    calibrationError: evaluation.calibrationError,
    accuracy: evaluation.accuracy,
    temperature: calibrationTraining.temperature,
    calibration: {
      bins: evaluation.probabilityBuckets,
      trainingSampleSize: calibrationTraining.sampleSize,
      split: {
        train: split.train.length,
        validation: split.validation.length,
        test: split.test.length,
      },
    },
  }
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
      accuracy: metrics.accuracy,
      calibrationVersion: `${input.modelVersion}:${scopeLeague}:${metrics.sampleSize}`,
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
        accuracy: metrics.accuracy,
        calibrationVersion: `${input.modelVersion}:${scopeLeague}:${metrics.sampleSize}`,
        temperature: metrics.temperature,
        calibration: metrics.calibration,
        calculatedAt: new Date(),
      },
    })
  if (!input.leagueId) await evaluateModelPromotion({ sport: input.sport, modelVersion: input.modelVersion })
}

export async function evaluateModelPromotion(input: {
  sport: string
  modelVersion: string
}): Promise<{ promote: boolean; reason: string }> {
  const version = (await db
    .select({ status: modelVersions.status })
    .from(modelVersions)
    .where(and(eq(modelVersions.id, input.modelVersion), eq(modelVersions.sport, input.sport)))
    .limit(1))[0]
  if (!version || version.status !== "candidate") return { promote: false, reason: "not_candidate" }

  const baselineVersion = (await db
    .select({ id: modelVersions.id })
    .from(modelVersions)
    .where(and(
      eq(modelVersions.sport, input.sport),
      ne(modelVersions.id, input.modelVersion),
      or(eq(modelVersions.status, "baseline"), eq(modelVersions.status, "active")),
    ))
    .orderBy(desc(modelVersions.activatedAt), desc(modelVersions.createdAt))
    .limit(1))[0]
  if (!baselineVersion) return { promote: false, reason: "missing_holdout_comparison" }
  const sharedRows = await db
    .select({
      eventId: modelForecasts.eventId,
      modelVersion: modelForecasts.modelVersion,
      probabilities: modelForecasts.probabilities,
      calibratedProbabilities: modelForecasts.calibratedProbabilities,
      homeTeam: modelForecasts.homeTeam,
      awayTeam: modelForecasts.awayTeam,
      homeScore: matchResults.homeScore,
      awayScore: matchResults.awayScore,
      outcome: matchResults.outcome,
      completedAt: matchResults.completedAt,
    })
    .from(modelForecasts)
    .innerJoin(matchResults, eq(matchResults.eventId, modelForecasts.eventId))
    .where(and(
      eq(modelForecasts.sport, input.sport),
      inArray(modelForecasts.modelVersion, [input.modelVersion, baselineVersion.id]),
    ))
    .orderBy(desc(matchResults.completedAt))
    .limit(10_000)
  const pairedByEvent = new Map<string, {
    completedAt: string
    candidate?: { probabilities: Record<string, number>; actualOutcome: string }
    baseline?: { probabilities: Record<string, number>; actualOutcome: string }
  }>()
  for (const row of sharedRows) {
    const probabilities = Object.keys(asProbabilities(row.calibratedProbabilities)).length > 0
      ? asProbabilities(row.calibratedProbabilities)
      : asProbabilities(row.probabilities)
    const actualOutcome = outcomeLabel(probabilities, row.homeTeam, row.awayTeam, row.homeScore, row.awayScore, row.outcome)
    if (!actualOutcome) continue
    const current = pairedByEvent.get(row.eventId) ?? { completedAt: row.completedAt.toISOString() }
    const sample = { probabilities, actualOutcome }
    if (row.modelVersion === input.modelVersion) current.candidate = sample
    if (row.modelVersion === baselineVersion.id) current.baseline = sample
    pairedByEvent.set(row.eventId, current)
  }
  const paired = [...pairedByEvent.values()]
    .filter((row): row is typeof row & { candidate: NonNullable<typeof row.candidate>; baseline: NonNullable<typeof row.baseline> } => Boolean(row.candidate && row.baseline))
    .sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt))
  const holdout = chronologicalEvaluationSplit(paired).test
  const candidate = evaluateForecastSamples(holdout.map((row) => ({ ...row.candidate, completedAt: row.completedAt })))
  const baseline = evaluateForecastSamples(holdout.map((row) => ({ ...row.baseline, completedAt: row.completedAt })))
  if (candidate.sampleSize === 0 || baseline.sampleSize === 0) {
    return { promote: false, reason: "missing_shared_holdout" }
  }

  const decision = promotionDecision(candidate, baseline)
  console.info("[aicarry:model-promotion]", {
    sport: input.sport,
    candidateModelVersion: input.modelVersion,
    baselineModelVersion: baselineVersion?.id,
    sharedHoldoutSample: holdout.length,
    ...decision,
  })
  if (!decision.promote) return decision
  await db.transaction(async (tx) => {
    await tx
      .update(modelVersions)
      .set({ status: "retired" })
      .where(and(eq(modelVersions.sport, input.sport), eq(modelVersions.status, "active")))
    await tx
      .update(modelVersions)
      .set({ status: "active", activatedAt: new Date() })
      .where(and(eq(modelVersions.id, input.modelVersion), eq(modelVersions.status, "candidate")))
  })
  return decision
}

/** Registers an offline-evaluated implementation without activating it. */
export async function registerCandidateModelVersion(input: {
  id: string
  sport: string
  parameters: Record<string, unknown>
  trainedFrom?: Date | null
  trainedTo?: Date | null
  trainingSampleSize?: number
}): Promise<void> {
  await db
    .insert(modelVersions)
    .values({
      id: input.id,
      sport: input.sport,
      status: "candidate",
      parameters: input.parameters,
      trainedFrom: input.trainedFrom ?? null,
      trainedTo: input.trainedTo ?? null,
      trainingSampleSize: Math.max(0, Math.floor(input.trainingSampleSize ?? 0)),
      activatedAt: null,
    })
    .onConflictDoNothing()
}

/**
 * Baselines compiled into this release are allowed immediately. Any future
 * model version must first be promoted from candidate to active by the
 * chronological holdout gate; merely deploying its code cannot activate it.
 */
export async function modelVersionMayServe(input: {
  sport: string
  modelVersion: string
}): Promise<boolean> {
  if (isBaselineModelVersion(input.modelVersion)) return true
  const version = (await db
    .select({ status: modelVersions.status })
    .from(modelVersions)
    .where(and(eq(modelVersions.id, input.modelVersion), eq(modelVersions.sport, input.sport)))
    .limit(1))[0]
  return version?.status === "active"
}

export interface CalibrationApplication {
  probabilities: Record<string, number>
  calibrationVersion: string
  sampleCount: number
}

export async function calibrationApplication(input: {
  modelVersion: string
  sport: string
  leagueId?: string | null
  probabilities: Record<string, number>
}): Promise<CalibrationApplication> {
  const scopeLeague = input.leagueId ?? "global"
  const metrics = await db
    .select({
      leagueId: modelMetrics.leagueId,
      sampleSize: modelMetrics.sampleSize,
      temperature: modelMetrics.temperature,
      calibrationVersion: modelMetrics.calibrationVersion,
      calibration: modelMetrics.calibration,
    })
    .from(modelMetrics)
    .where(and(
      eq(modelMetrics.modelVersion, input.modelVersion),
      eq(modelMetrics.sport, input.sport),
      input.leagueId
        ? or(eq(modelMetrics.leagueId, scopeLeague), eq(modelMetrics.leagueId, "global"))
        : eq(modelMetrics.leagueId, "global"),
    ))
    .limit(2)
  const calibrationSampleCount = (value: unknown): number => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return 0
    const count = (value as Record<string, unknown>).trainingSampleSize
    return typeof count === "number" && Number.isFinite(count) ? count : 0
  }
  const exactMetric = metrics.find((candidate) => candidate.leagueId === scopeLeague)
  const globalMetric = metrics.find((candidate) => candidate.leagueId === "global")
  const metric = input.leagueId
    ? exactMetric && calibrationSampleCount(exactMetric.calibration) >= 100 ? exactMetric : globalMetric ?? exactMetric
    : globalMetric
  const sampleCount = metric ? calibrationSampleCount(metric.calibration) : 0
  if (!metric || sampleCount < 100 || metric.temperature === null) {
    return {
      probabilities: input.probabilities,
      calibrationVersion: `uncalibrated:${input.modelVersion}`,
      sampleCount,
    }
  }
  return {
    probabilities: applyTemperatureCalibration(input.probabilities, metric.temperature),
    calibrationVersion: metric.calibrationVersion ?? `${input.modelVersion}:${metric.leagueId}:${metric.sampleSize}`,
    sampleCount,
  }
}

export async function calibratedProbabilities(input: {
  modelVersion: string
  sport: string
  leagueId?: string | null
  probabilities: Record<string, number>
}): Promise<Record<string, number>> {
  return (await calibrationApplication(input)).probabilities
}
