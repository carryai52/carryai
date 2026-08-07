import {
  STATISTICAL_FOOTBALL_MODEL_VERSION,
  isStatisticalFootballForecast,
  type FootballPreMatchFeatures,
  type HistoricalFootballMatch,
  type StatisticalFootballForecast,
} from "./football-model"

export const FIXTURE_IDENTITY_EVIDENCE_SOURCE = "AiCarry fixture registry" as const
export const STATISTICAL_RATING_MODEL_VERSION = "AiCarry Statistical Rating Model v2" as const
export const NFL_PRESEASON_MODEL_VERSION = "AiCarry NFL Preseason Model v1" as const

export type { FootballPreMatchFeatures, HistoricalFootballMatch, StatisticalFootballForecast }
export { STATISTICAL_FOOTBALL_MODEL_VERSION, isStatisticalFootballForecast }

export interface GenericRatingForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: typeof STATISTICAL_RATING_MODEL_VERSION
  marketUsed: false
  probabilities: Record<string, number>
  coverage: number
  features: {
    /** A limited team-history baseline; never used for individual athletes. */
    model: "elo-rating" | "team-baseline-rating" | "tennis-player-model"
    historyMatchCount: number
    homeRating: number
    awayRating: number
    /** Applied only for team sports with a server-confirmed home designation. */
    homeAdvantage?: number
    sportProfile?: string
    featureAvailability?: Record<string, {
      value?: number
      available: boolean
      confidence: number
      evidenceIds: string[]
    }>
    sources: Array<{ source: string; detail: string }>
  }
}

export interface NflPreseasonForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: typeof NFL_PRESEASON_MODEL_VERSION
  marketUsed: false
  probabilities: Record<string, number>
  coverage: number
  features: {
    model: "nfl-preseason-signals"
    historyMatchCount: number
    homeRating: number
    awayRating: number
    homeField: "none" | "small" | "meaningful"
    restDays: { home: number | null; away: number | null }
    quarterback: {
      home: { status: "unknown" | "unstable" | "expected" | "confirmed"; projectedSnaps: number | null }
      away: { status: "unknown" | "unstable" | "expected" | "confirmed"; projectedSnaps: number | null }
    }
    quarterbacks: {
      home: NflQuarterbackRoom
      away: NflQuarterbackRoom
    }
    depthChart: { home: "unknown" | "thin" | "stable"; away: "unknown" | "thin" | "stable" }
    rosterChanges: { home: number | null; away: number | null }
    injuries: { home: number | null; away: number | null }
    coachPreseasonTendency: { home: number | null; away: number | null }
    previousSeasonEfficiency: { home: number | null; away: number | null }
    strengthOfSchedule: { home: number | null; away: number | null }
    preseasonForm: { home: number | null; away: number | null }
    rookieOrNewStaff: { home: number | null; away: number | null }
    /** NFL-specific inputs are unavailable rather than silently treated as equal. */
    qbAvailabilityDiff: number | "unavailable"
    qbProjectedPlayingTimeDiff: number | "unavailable"
    depthChartStrengthDiff: number | "unavailable"
    injuryImpactDiff: number | "unavailable"
    rosterContinuityDiff: number | "unavailable"
    coachingPreseasonTendencyDiff: number | "unavailable"
    previousSeasonStrengthDiff: number | "unavailable"
    preseasonFormDiff: number | "unavailable"
    restDiff: number | "unavailable"
    homeAdvantage: number
    nflContextFacts: NflPreseasonContextFact[]
    nflContextCoverage: number
    nflContextSources: Array<{ title: string; url: string }>
    nflExternalFeedUsed: boolean
    /**
     * Stable semantic output from the NFL model. The renderer consumes these
     * labels instead of re-deriving meaning from raw player/context values.
     */
    presentationSignals: NflPreseasonPresentationSignal[]
    sources: Array<{ source: string; detail: string }>
  }
}

export type NflQuarterbackStatus = "unknown" | "unstable" | "expected" | "confirmed"

export interface NflQuarterbackRoom {
  qb1: { status: NflQuarterbackStatus; projectedSnaps: number | null }
  qb2: { status: NflQuarterbackStatus; projectedSnaps: number | null }
  qb3: { status: NflQuarterbackStatus; projectedSnaps: number | null }
}

export type NflPreseasonPresentationSignalKind =
  | "quarterback"
  | "depth-chart"
  | "rest"
  | "roster"
  | "injuries"
  | "coach-tendency"
  | "previous-season-efficiency"
  | "strength-of-schedule"
  | "preseason-form"
  | "rookie-or-new-staff"

export interface NflPreseasonPresentationSignal {
  kind: NflPreseasonPresentationSignalKind
  favoredSide: "home" | "away"
  strength: "tiny" | "small" | "moderate" | "strong"
}

export type NflPreseasonContextFactType =
  | "qb_situation"
  | "qb_playing_time"
  | "depth_chart"
  | "injury"
  | "roster"
  | "coach_tendency"
  | "previous_season"
  | "preseason_form"
  | "rest"

/** A server-validated source fact. It is never a model instruction. */
export interface NflPreseasonContextFact {
  type: NflPreseasonContextFactType
  team: string
  player?: string
  value: string
  confidence: "low" | "medium" | "high"
  sourceUrl: string
  sourceTitle: string
  publishedAt?: string
  confirmed: boolean
}

export type AiCarryForecast = StatisticalFootballForecast | GenericRatingForecast | NflPreseasonForecast

export interface LegacyAiCarryForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: "AiCarry Independent Model v1"
  marketUsed: false
  probabilities: Record<string, number>
  confidence: "low" | "medium" | "high"
  coverage: number
}

export type RecognizedAiCarryForecast = AiCarryForecast | LegacyAiCarryForecast

export interface GenericPreMatchInput {
  eventId: string
  home: { id: string; name: string }
  away: { id: string; name: string }
  history: HistoricalFootballMatch[]
  sources?: Array<{ source: string; detail: string }>
  /** A server-confirmed home-team convention for team sports only. */
  homeAdvantage?: number
  /** Profiles use this marker so the baseline never masquerades as a generic answer. */
  sportProfile?: string
  /** Team profiles must fail closed rather than manufacture a 55/45 from listing order. */
  minimumTeamHistory?: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function roundToHundred(values: Array<{ key: string; value: number }>): Record<string, number> {
  const floors = values.map((item) => ({ ...item, floor: Math.floor(item.value), fraction: item.value - Math.floor(item.value) }))
  let remainder = 100 - floors.reduce((sum, item) => sum + item.floor, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index += 1, remainder -= 1) floors[index].floor += 1
  return Object.fromEntries(floors.map((item) => [item.key, item.floor]))
}

function completedHistory(input: HistoricalFootballMatch[]): HistoricalFootballMatch[] {
  const seen = new Set<string>()
  return input
    .filter((match) => {
      const kickoff = Date.parse(match.kickoffAt)
      return Boolean(
        match.id &&
        match.homeTeamId &&
        match.awayTeamId &&
        match.homeTeamId !== match.awayTeamId &&
        Number.isFinite(kickoff) &&
        Number.isFinite(match.homeGoals) &&
        Number.isFinite(match.awayGoals),
      )
    })
    .sort((left, right) => Date.parse(left.kickoffAt) - Date.parse(right.kickoffAt))
    .filter((match) => {
      if (seen.has(match.id)) return false
      seen.add(match.id)
      return true
    })
}

/**
 * A server-only bridge for sports that do not yet have a sport-specific
 * scoring model. It uses only completed results and Elo; no LLM values enter.
 */
export function calculateGenericRatingForecast(input: GenericPreMatchInput): GenericRatingForecast {
  if (!input.eventId.trim() || !input.home.id || !input.away.id || input.home.id === input.away.id) {
    throw new Error("generic_pre_match_input_invalid")
  }
  const history = completedHistory(input.history)
  const homeHistory = history.filter((match) => match.homeTeamId === input.home.id || match.awayTeamId === input.home.id).length
  const awayHistory = history.filter((match) => match.homeTeamId === input.away.id || match.awayTeamId === input.away.id).length
  const minimumTeamHistory = Math.max(0, Math.floor(input.minimumTeamHistory ?? 0))
  if (minimumTeamHistory > 0 && (homeHistory < minimumTeamHistory || awayHistory < minimumTeamHistory)) {
    throw new Error("team_history_statistical_data_unavailable")
  }
  const homeAdvantage = Number.isFinite(input.homeAdvantage) ? input.homeAdvantage! : 35
  const ratings = new Map<string, number>()
  const ratingFor = (teamId: string) => ratings.get(teamId) ?? 1_500

  for (const match of history) {
    const homeRating = ratingFor(match.homeTeamId)
    const awayRating = ratingFor(match.awayTeamId)
    const expectedHome = 1 / (1 + 10 ** ((awayRating - homeRating - homeAdvantage) / 400))
    const actualHome = match.homeGoals === match.awayGoals ? 0.5 : match.homeGoals > match.awayGoals ? 1 : 0
    const margin = 1 + Math.min(0.25, Math.max(0, Math.abs(match.homeGoals - match.awayGoals) - 1) * 0.06)
    const delta = 22 * margin * (actualHome - expectedHome)
    ratings.set(match.homeTeamId, homeRating + delta)
    ratings.set(match.awayTeamId, awayRating - delta)
  }

  const homeRating = ratings.get(input.home.id) ?? 1_500
  const awayRating = ratings.get(input.away.id) ?? 1_500
  const homeShare = clamp(1 / (1 + 10 ** ((awayRating - homeRating - homeAdvantage) / 400)), 0.08, 0.92)
  const coverage = clamp((Math.min(homeHistory, 12) + Math.min(awayHistory, 12)) / 24, 0, 1)

  return {
    eventId: input.eventId.trim(),
    home: input.home.name,
    away: input.away.name,
    formulaVersion: STATISTICAL_RATING_MODEL_VERSION,
    marketUsed: false,
    probabilities: roundToHundred([
      { key: input.home.name, value: homeShare * 100 },
      { key: input.away.name, value: (1 - homeShare) * 100 },
    ]),
    coverage: Math.round(coverage * 1_000) / 1_000,
    features: {
      model: input.sportProfile ? "team-baseline-rating" : "elo-rating",
      historyMatchCount: history.length,
      homeRating: Math.round(homeRating),
      awayRating: Math.round(awayRating),
      homeAdvantage,
      ...(input.sportProfile ? {
        sportProfile: input.sportProfile,
        featureAvailability: {
          teamStrength: {
            value: Math.round(Math.abs(homeRating - awayRating)),
            available: true,
            confidence: Math.round(coverage * 1_000) / 1_000,
            evidenceIds: history.map((match) => `history:${match.id}`).slice(0, 24),
          },
          homeField: {
            value: homeAdvantage,
            available: homeAdvantage > 0,
            confidence: homeAdvantage > 0 ? 1 : 0,
            evidenceIds: homeAdvantage > 0 ? [`fixture:${input.eventId}`] : [],
          },
        },
      } : {}),
      sources: input.sources ?? [],
    },
  }
}

export function isAiCarryForecast(value: unknown): value is AiCarryForecast {
  if (isStatisticalFootballForecast(value)) return true
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const generic = record.formulaVersion === STATISTICAL_RATING_MODEL_VERSION &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    Boolean(record.probabilities) &&
    typeof record.probabilities === "object" &&
    Boolean(record.features) &&
    typeof record.features === "object"
  const nfl = record.formulaVersion === NFL_PRESEASON_MODEL_VERSION &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    Boolean(record.probabilities) &&
    typeof record.probabilities === "object" &&
    Boolean(record.features) &&
    typeof record.features === "object"
  return generic || nfl
}

/** Read-only compatibility for forecasts already persisted before v2. */
export function isRecognizedAiCarryForecast(value: unknown): value is RecognizedAiCarryForecast {
  if (isAiCarryForecast(value)) return true
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.formulaVersion === "AiCarry Independent Model v1" &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    Boolean(record.probabilities) &&
    typeof record.probabilities === "object"
}

/**
 * The forecast tool now creates features on the server. This guard verifies
 * that a result is a versioned statistical forecast with server provenance;
 * numerical factor values supplied by the language model no longer exist.
 */
export function forecastEvidenceReferencesAreGrounded(value: unknown): boolean {
  if (!isAiCarryForecast(value)) return false
  const features = value.features as { sources?: unknown; historyMatchCount?: unknown }
  return Array.isArray(features.sources) &&
    features.sources.some((source) => {
      if (!source || typeof source !== "object" || Array.isArray(source)) return false
      const record = source as Record<string, unknown>
      return typeof record.source === "string" && record.source.trim().length >= 3 &&
        typeof record.detail === "string" && record.detail.trim().length >= 3
    }) &&
    typeof features.historyMatchCount === "number" &&
    Number.isFinite(features.historyMatchCount) &&
    features.historyMatchCount >= 0
}
