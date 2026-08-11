import {
  TENNIS_MODEL_VERSION,
  type AiCarryForecast,
  type SportSpecificTeamForecast,
} from "./forecast-engine"
import type {
  SportForecastModel,
  SportModelEvent,
  SportModelSignal,
  SportRawPrediction,
} from "./sport-forecast-model"

/**
 * Tennis is player- and surface-specific. The service is intentionally unable
 * to fall back to team history or listing-order home advantage.
 */
export interface TennisForecastRequest {
  eventId: string
  sport: string
  sportKey: string
  tournament?: string
  home: string
  away: string
  startTime: string
}

export interface TennisPlayerSnapshot {
  player: string
  overallElo?: number
  surfaceElo?: number
  holdRate?: number
  breakRate?: number
  firstServePointsWon?: number
  secondServePointsWon?: number
  returnPointsWon?: number
  recentOpponentAdjustedForm?: number
  fatigue?: number
  availability?: "available" | "limited" | "out"
  evidenceIds?: string[]
}

interface TennisSnapshotPayload {
  players?: TennisPlayerSnapshot[]
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en").replace(/[^a-z0-9\p{L}]+/gu, " ").trim()
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function roundToHundred(home: string, away: string, homeProbability: number): Record<string, number> {
  const homeRounded = Math.round(clamp(homeProbability, 0.05, 0.95) * 100)
  return { [home]: homeRounded, [away]: 100 - homeRounded }
}

function dataUrl(): string | undefined {
  const value = process.env.CARRY_TENNIS_CONTEXT_URL?.trim()
  return value && /^https:\/\//u.test(value) ? value : undefined
}

async function loadSnapshots(): Promise<TennisPlayerSnapshot[]> {
  const url = dataUrl()
  if (!url) return []
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6_000) })
    if (!response.ok) return []
    const payload = await response.json() as TennisSnapshotPayload
    return Array.isArray(payload.players) ? payload.players : []
  } catch {
    return []
  }
}

function snapshotFor(players: readonly TennisPlayerSnapshot[], player: string): TennisPlayerSnapshot | undefined {
  return players.find((candidate) => normalized(candidate.player) === normalized(player))
}

function availabilityValue(snapshot: TennisPlayerSnapshot): number | undefined {
  if (snapshot.availability === "out") return -1
  if (snapshot.availability === "limited") return -0.4
  if (snapshot.availability === "available") return 0
  return undefined
}

function weightedDifference(home: TennisPlayerSnapshot, away: TennisPlayerSnapshot): {
  value: number
  available: number
  total: number
} {
  const pairs: Array<[number | undefined, number | undefined, number]> = [
    [finite(home.overallElo), finite(away.overallElo), 0.34],
    [finite(home.surfaceElo), finite(away.surfaceElo), 0.26],
    [finite(home.holdRate), finite(away.holdRate), 0.08],
    [finite(home.breakRate), finite(away.breakRate), 0.08],
    [finite(home.firstServePointsWon), finite(away.firstServePointsWon), 0.05],
    [finite(home.secondServePointsWon), finite(away.secondServePointsWon), 0.05],
    [finite(home.returnPointsWon), finite(away.returnPointsWon), 0.05],
    [finite(home.recentOpponentAdjustedForm), finite(away.recentOpponentAdjustedForm), 0.05],
    [finite(home.fatigue), finite(away.fatigue), 0.02],
    [availabilityValue(home), availabilityValue(away), 0.02],
  ]
  let value = 0
  let available = 0
  const total = pairs.reduce((sum, [, , weight]) => sum + weight, 0)
  for (const [homeValue, awayValue, weight] of pairs) {
    if (homeValue === undefined || awayValue === undefined) continue
    // Rating scales vary by provider. Every component is bounded before its
    // configured weight can affect the final player-strength delta.
    value += clamp(homeValue - awayValue, -250, 250) * weight
    available += weight
  }
  return { value, available, total }
}

interface TennisRuntimeContext {
  verifiedFactIds: string[]
}

type RatedTennisPlayerSnapshot = TennisPlayerSnapshot & {
  overallElo: number
  surfaceElo: number
}

interface TennisRuntimeFeatures {
  event: SportModelEvent
  home: RatedTennisPlayerSnapshot
  away: RatedTennisPlayerSnapshot
  difference: ReturnType<typeof weightedDifference>
  evidenceIds: string[]
  coverage: number
}

interface TennisRuntimePrediction extends SportRawPrediction {
  forecast: SportSpecificTeamForecast
}

export class TennisForecastService implements SportForecastModel<
  TennisPlayerSnapshot[],
  TennisRuntimeContext,
  TennisRuntimeFeatures,
  TennisRuntimePrediction
> {
  readonly id = "tennis-player-model"
  readonly modelVersion = TENNIS_MODEL_VERSION

  collectHistoricalData(_event: SportModelEvent): Promise<TennisPlayerSnapshot[]> {
    void _event
    return loadSnapshots()
  }

  async collectContext(_event: SportModelEvent): Promise<TennisRuntimeContext> {
    void _event
    return { verifiedFactIds: [] }
  }

  buildFeatures(
    event: SportModelEvent,
    snapshots: TennisPlayerSnapshot[],
    _context: TennisRuntimeContext,
  ): TennisRuntimeFeatures {
    void _context
    const home = snapshotFor(snapshots, event.home)
    const away = snapshotFor(snapshots, event.away)
    if (!home || !away || home.availability === "out" || away.availability === "out") {
      throw new Error("tennis_statistical_data_unavailable")
    }
    const difference = weightedDifference(home, away)
    // Both overall and surface strength are required. Without them, a player
    // cannot receive an advantage merely because they are listed first.
    if (home.overallElo === undefined || away.overallElo === undefined || home.surfaceElo === undefined || away.surfaceElo === undefined || difference.available < 0.6) {
      throw new Error("tennis_statistical_data_unavailable")
    }
    const evidenceIds = [...new Set([...(home.evidenceIds ?? []), ...(away.evidenceIds ?? [])])]
    const coverage = Math.round((difference.available / difference.total) * 1_000) / 1_000
    return {
      event,
      home: home as RatedTennisPlayerSnapshot,
      away: away as RatedTennisPlayerSnapshot,
      difference,
      evidenceIds,
      coverage,
    }
  }

  predict(features: TennisRuntimeFeatures): TennisRuntimePrediction {
    const { event, home, away, difference, evidenceIds, coverage } = features
    const homeProbability = 1 / (1 + Math.exp(-difference.value / 75))
    const probabilities = roundToHundred(event.home, event.away, homeProbability)
    const rawProbabilities = {
      [event.home]: homeProbability * 100,
      [event.away]: (1 - homeProbability) * 100,
    }
    const createdAt = new Date().toISOString()
    const forecast: SportSpecificTeamForecast = {
      eventId: event.eventId,
      home: event.home,
      away: event.away,
      formulaVersion: TENNIS_MODEL_VERSION,
      modelVersion: TENNIS_MODEL_VERSION,
      calibrationVersion: "uncalibrated-v1",
      sportProfile: "tennis",
      marketUsed: false,
      probabilities,
      rawProbabilities,
      calibratedProbabilities: rawProbabilities,
      coverage,
      signals: [
        {
          id: "tennis:player-strength",
          featureIds: ["overallElo", "surfaceElo"],
          favoredSide: homeProbability === 0.5 ? "neutral" : homeProbability > 0.5 ? "home" : "away",
          strength: Math.abs(homeProbability - 0.5) >= 0.2 ? "strong" : Math.abs(homeProbability - 0.5) >= 0.1 ? "moderate" : "small",
        },
      ],
      evidenceIds,
      createdAt,
      dataSnapshotAt: createdAt,
      features: {
        model: "tennis-player-model",
        historyMatchCount: 0,
        homeRating: Math.round(home.overallElo),
        awayRating: Math.round(away.overallElo),
        sportProfile: "tennis",
        featureAvailability: {
          overallElo: { id: "overallElo", value: Math.abs(home.overallElo - away.overallElo), available: true, confidence: 1, evidenceIds, sourceType: "verified-context" },
          surfaceElo: { id: "surfaceElo", value: Math.abs(home.surfaceElo - away.surfaceElo), available: true, confidence: 1, evidenceIds, sourceType: "verified-context" },
          serveReturn: { id: "serveReturn", available: difference.available >= 0.8, confidence: coverage, evidenceIds, sourceType: "verified-context" },
          fatigue: { id: "fatigue", available: home.fatigue !== undefined && away.fatigue !== undefined, confidence: coverage, evidenceIds, sourceType: "verified-context" },
          availability: { id: "availability", available: home.availability !== undefined && away.availability !== undefined, confidence: coverage, evidenceIds, sourceType: "verified-context" },
        },
        sources: [{ source: "Tennis player context", detail: "server-provided player and surface metrics" }],
      },
    }
    return { probabilities: rawProbabilities, forecast }
  }

  calibrate(rawPrediction: TennisRuntimePrediction): SportRawPrediction {
    return { probabilities: rawPrediction.probabilities }
  }

  buildSignals(_features: TennisRuntimeFeatures, prediction: SportRawPrediction): SportModelSignal[] {
    return (prediction as TennisRuntimePrediction).forecast.signals
  }

  async calculate(request: TennisForecastRequest): Promise<AiCarryForecast> {
    const event: SportModelEvent = {
      eventId: request.eventId,
      sport: request.sport,
      sportKey: request.sportKey,
      league: request.tournament,
      home: request.home,
      away: request.away,
      startTime: request.startTime,
    }
    const [historical, context] = await Promise.all([
      this.collectHistoricalData(event),
      this.collectContext(event),
    ])
    const features = this.buildFeatures(event, historical, context)
    const raw = this.predict(features)
    const calibrated = await this.calibrate(raw)
    this.buildSignals(features, { ...raw, probabilities: calibrated.probabilities })
    return raw.forecast
  }
}

export const tennisForecastService = new TennisForecastService()
