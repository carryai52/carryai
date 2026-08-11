import {
  STATISTICAL_FOOTBALL_MODEL_VERSION,
  isStatisticalFootballForecast,
  type FootballPreMatchFeatures,
  type HistoricalFootballMatch,
  type StatisticalFootballForecast,
} from "./football-model"

export const FIXTURE_IDENTITY_EVIDENCE_SOURCE = "AiCarry fixture registry" as const
export const STATISTICAL_RATING_MODEL_VERSION = "AiCarry Statistical Rating Model v2" as const
export const NFL_PRESEASON_MODEL_VERSION = "AiCarry NFL Preseason Model v2" as const
export const BASKETBALL_MODEL_VERSION = "AiCarry Basketball Margin Model v1" as const
export const NFL_REGULAR_MODEL_VERSION = "AiCarry NFL Regular Margin Model v1" as const
export const HOCKEY_MODEL_VERSION = "AiCarry Hockey Goal Distribution Model v1" as const
export const BASEBALL_MODEL_VERSION = "AiCarry Baseball Run Distribution Model v1" as const
export const CRICKET_T20_MODEL_VERSION = "AiCarry Cricket T20 Form Model v1" as const
export const CRICKET_ODI_MODEL_VERSION = "AiCarry Cricket ODI Form Model v1" as const
export const CRICKET_TEST_MODEL_VERSION = "AiCarry Cricket Test Outcome Model v1" as const
export const RUGBY_MODEL_VERSION = "AiCarry Rugby Margin Model v1" as const
export const VOLLEYBALL_MODEL_VERSION = "AiCarry Volleyball Set Model v1" as const
export const HANDBALL_MODEL_VERSION = "AiCarry Handball Goal Model v1" as const
export const TENNIS_MODEL_VERSION = "AiCarry Tennis Player Model v1" as const
export const ESPORTS_SERIES_MODEL_VERSION = "AiCarry Esports Series Form Model v1" as const

export type SportSpecificModelVersion =
  | typeof BASKETBALL_MODEL_VERSION
  | typeof NFL_REGULAR_MODEL_VERSION
  | typeof HOCKEY_MODEL_VERSION
  | typeof BASEBALL_MODEL_VERSION
  | typeof CRICKET_T20_MODEL_VERSION
  | typeof CRICKET_ODI_MODEL_VERSION
  | typeof CRICKET_TEST_MODEL_VERSION
  | typeof RUGBY_MODEL_VERSION
  | typeof VOLLEYBALL_MODEL_VERSION
  | typeof HANDBALL_MODEL_VERSION
  | typeof TENNIS_MODEL_VERSION
  | typeof ESPORTS_SERIES_MODEL_VERSION

export type { FootballPreMatchFeatures, HistoricalFootballMatch, StatisticalFootballForecast }
export { STATISTICAL_FOOTBALL_MODEL_VERSION, isStatisticalFootballForecast }

/** Read-only compatibility shape for snapshots created before sport profiles. */
export interface GenericRatingForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: typeof STATISTICAL_RATING_MODEL_VERSION
  calibrationVersion?: string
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
      sourceType?: string
    }>
    sources: Array<{ source: string; detail: string }>
  }
}

export interface SportSpecificTeamForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: SportSpecificModelVersion
  modelVersion: SportSpecificModelVersion
  calibrationVersion: string
  sportProfile: string
  marketUsed: false
  probabilities: Record<string, number>
  rawProbabilities: Record<string, number>
  calibratedProbabilities: Record<string, number>
  coverage: number
  signals: Array<{
    id: string
    featureIds: string[]
    favoredSide: "home" | "away" | "neutral"
    strength: "tiny" | "small" | "moderate" | "strong"
  }>
  evidenceIds: string[]
  createdAt: string
  dataSnapshotAt: string
  features: {
    model:
      | "basketball-margin"
      | "nfl-regular-margin"
      | "hockey-goal-distribution"
      | "baseball-run-distribution"
      | "cricket-t20-form"
      | "cricket-odi-form"
      | "cricket-test-outcome"
      | "rugby-margin"
      | "volleyball-set"
      | "handball-goal"
      | "tennis-player-model"
      | "esports-series-form"
    historyMatchCount: number
    homeRating: number
    awayRating: number
    homeAdvantage?: number
    sportProfile: string
    featureAvailability: Record<string, {
      id: string
      value?: number
      available: boolean
      confidence: number
      evidenceIds: string[]
      sourceType: string
    }>
    sources: Array<{ source: string; detail: string }>
  }
}

export interface NflPreseasonForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: typeof NFL_PRESEASON_MODEL_VERSION
  modelVersion: typeof NFL_PRESEASON_MODEL_VERSION
  calibrationVersion: string
  sportProfile: "nfl-preseason"
  marketUsed: false
  probabilities: Record<string, number>
  rawProbabilities: Record<string, number>
  calibratedProbabilities: Record<string, number>
  coverage: number
  signals: Array<{
    id: string
    featureIds: string[]
    favoredSide: "home" | "away" | "neutral"
    strength: "tiny" | "small" | "moderate" | "strong"
  }>
  evidenceIds: string[]
  createdAt: string
  dataSnapshotAt: string
  features: {
    model: "nfl-preseason-signals"
    historyMatchCount: number
    homeRating: number | null
    awayRating: number | null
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
    featureAvailability: Record<string, {
      id: string
      value?: number
      available: boolean
      confidence: number
      evidenceIds: string[]
      sourceType: "historical-results" | "fixture" | "official-context" | "verified-context" | "unavailable"
    }>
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

export type AiCarryForecast = StatisticalFootballForecast | GenericRatingForecast | SportSpecificTeamForecast | NflPreseasonForecast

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
  const sportSpecificVersions = new Set<string>([
    BASKETBALL_MODEL_VERSION,
    NFL_REGULAR_MODEL_VERSION,
    HOCKEY_MODEL_VERSION,
    BASEBALL_MODEL_VERSION,
    CRICKET_T20_MODEL_VERSION,
    CRICKET_ODI_MODEL_VERSION,
    CRICKET_TEST_MODEL_VERSION,
    RUGBY_MODEL_VERSION,
    VOLLEYBALL_MODEL_VERSION,
    HANDBALL_MODEL_VERSION,
    TENNIS_MODEL_VERSION,
    ESPORTS_SERIES_MODEL_VERSION,
  ])
  const sportSpecific = typeof record.formulaVersion === "string" &&
    sportSpecificVersions.has(record.formulaVersion) &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    Boolean(record.probabilities) &&
    typeof record.probabilities === "object" &&
    Boolean(record.features) &&
    typeof record.features === "object"
  return generic || nfl || sportSpecific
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
