import { createHash } from "node:crypto"
import {
  NFL_PRESEASON_MODEL_VERSION,
  type HistoricalFootballMatch,
  type NflPreseasonForecast,
  type NflPreseasonContextFact,
  type NflPreseasonPresentationSignal,
  type NflPreseasonPresentationSignalKind,
  type NflQuarterbackRoom,
  type NflQuarterbackStatus,
} from "./forecast-engine"
import {
  collectNflPreseasonContext,
  nflPreseasonContextTtlMs,
  type NflPreseasonContextCollection,
} from "./nfl-preseason-context"
import {
  unavailableSportFeature,
  type SportForecastModel,
  type SportModelEvent,
  type SportModelFeature,
  type SportModelSignal,
  type SportRawPrediction,
} from "./sport-forecast-model"
import {
  collectNflPreseasonHistoricalData,
  type NflBaselineContext,
  type NflPreseasonHistoricalData,
} from "./nfl-history-provider"

type UnknownRecord = Record<string, unknown>
const EXTERNAL_CONTEXT_TTL_MS = 45 * 60 * 1_000
const MAX_EXTERNAL_CONTEXT_CACHE_ENTRIES = 100
const externalContextCache = new Map<string, { expiresAt: number; context: NflPreseasonContext | null }>()
const nflForecastRuntimeTimings = new WeakMap<object, { contextCollectionMs: number }>()
const MAX_CONTEXT_REVISIONS = 500
const verifiedContextByEvent = new Map<string, {
  revision: string
  context: NflPreseasonContextCollection
  expiresAt: number
}>()

export function getNflForecastRuntimeTimings(forecast: NflPreseasonForecast): { contextCollectionMs: number } {
  return nflForecastRuntimeTimings.get(forecast as object) ?? { contextCollectionMs: 0 }
}

function pruneExternalContextCache(now: number): void {
  for (const [key, cached] of externalContextCache) {
    if (cached.expiresAt <= now) externalContextCache.delete(key)
  }
  while (externalContextCache.size > MAX_EXTERNAL_CONTEXT_CACHE_ENTRIES) {
    const oldest = [...externalContextCache.entries()]
      .sort((left, right) => left[1].expiresAt - right[1].expiresAt)[0]
    if (!oldest) break
    externalContextCache.delete(oldest[0])
  }
}

export function nflPreseasonContextRevision(context: NflPreseasonContextCollection): string {
  const confirmed = context.facts
    .filter((fact) => fact.confirmed)
    .map((fact) => JSON.stringify({
      type: fact.type,
      team: fact.team,
      player: fact.player ?? null,
      value: fact.value,
      sourceUrl: fact.sourceUrl,
      publishedAt: fact.publishedAt ?? null,
    }))
    .sort()
  const verifiedFeatureSnapshot = JSON.stringify({
    home: context.home ?? null,
    away: context.away ?? null,
    externalFeedUsed: context.externalFeedUsed,
  })
  return confirmed.length > 0 || context.home || context.away
    ? `sha256:${createHash("sha256").update(`${confirmed.join("|")}|${verifiedFeatureSnapshot}`).digest("hex")}`
    : "no-confirmed-context"
}

function rememberVerifiedContext(
  eventId: string,
  context: NflPreseasonContextCollection,
  startTime: string,
): { revision: string; context: NflPreseasonContextCollection; changed: boolean } {
  const now = Date.now()
  for (const [key, cached] of verifiedContextByEvent) {
    if (cached.expiresAt <= now) verifiedContextByEvent.delete(key)
  }
  const previous = verifiedContextByEvent.get(eventId)
  const hasVerifiedInputs = context.facts.some((fact) => fact.confirmed) || Boolean(context.home || context.away)
  // A temporary search outage is not evidence that previously confirmed QB
  // or injury facts ceased to exist. Keep the last verified snapshot for one
  // bounded research-cache window, never for the process lifetime.
  if (!hasVerifiedInputs && previous) {
    return { revision: previous.revision, context: previous.context, changed: false }
  }
  const revision = nflPreseasonContextRevision(context)
  verifiedContextByEvent.delete(eventId)
  verifiedContextByEvent.set(eventId, {
    revision,
    context,
    expiresAt: now + nflPreseasonContextTtlMs(startTime, now),
  })
  while (verifiedContextByEvent.size > MAX_CONTEXT_REVISIONS) {
    const oldest = verifiedContextByEvent.keys().next().value
    if (!oldest) break
    verifiedContextByEvent.delete(oldest)
  }
  return { revision, context, changed: Boolean(previous && previous.revision !== revision) }
}

export interface NflPreseasonForecastRequest {
  eventId: string
  home: string
  away: string
  startTime: string
}

export interface NflPreseasonTeamContext {
  /** 0–100 team-strength value from a maintained NFL data feed. */
  strengthRating?: number
  /** Preferred QB room input. Legacy QB1 fields below remain supported. */
  quarterbacks?: Partial<Record<"qb1" | "qb2" | "qb3", {
    status?: NflQuarterbackStatus
    projectedSnaps?: number
  }>>
  quarterbackStatus?: "unknown" | "unstable" | "expected" | "confirmed"
  projectedStarterSnaps?: number
  depthChart?: "unknown" | "thin" | "stable"
  /** Signed, normalized values: positive helps the team and negative hurts it. */
  rosterChangeScore?: number
  injuryImpact?: number
  coachPreseasonTendency?: number
  previousSeasonEfficiency?: number
  strengthOfSchedule?: number
  rookieOrNewStaff?: number
  /** Confirmed preseason W/L signal on a -1..1 scale. */
  preseasonForm?: number
  /** Confirmed days of rest; absent means unavailable rather than equal. */
  restDays?: number
}

export interface NflPreseasonContext {
  home?: NflPreseasonTeamContext
  away?: NflPreseasonTeamContext
  source?: string
}

export interface NflPreseasonCalculationInput extends NflPreseasonForecastRequest {
  homeTeam: { id: string; name: string }
  awayTeam: { id: string; name: string }
  history: HistoricalFootballMatch[]
  context?: NflPreseasonContext | null
  contextFacts?: readonly NflPreseasonContextFact[]
  contextCoverage?: number
  contextSources?: Array<{ title: string; url: string }>
  externalFeedUsed?: boolean
  historicalSources?: Array<{ source: string; detail: string }>
}

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function signedValue(value: unknown): number | null {
  const number = finiteNumber(value)
  return number === null ? null : Math.max(-1, Math.min(1, number))
}

function boundedStrength(value: unknown): number | null {
  const number = finiteNumber(value)
  return number === null ? null : Math.max(0, Math.min(100, number))
}

function boundedRestDays(value: unknown): number | null {
  const number = finiteNumber(value)
  return number === null ? null : Math.max(0, Math.min(21, Math.round(number)))
}

function quarterBackStatus(value: unknown): NflQuarterbackStatus {
  return value === "unstable" || value === "expected" || value === "confirmed" ? value : "unknown"
}

function depthChart(value: unknown): NflPreseasonForecast["features"]["depthChart"]["home"] {
  return value === "thin" || value === "stable" ? value : "unknown"
}

function roundToHundred(values: Array<{ key: string; value: number }>): Record<string, number> {
  const floors = values.map((item) => ({ ...item, floor: Math.floor(item.value), fraction: item.value - Math.floor(item.value) }))
  let remainder = 100 - floors.reduce((sum, item) => sum + item.floor, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index += 1, remainder -= 1) floors[index].floor += 1
  return Object.fromEntries(floors.map((item) => [item.key, item.floor]))
}

function stableHistory(history: HistoricalFootballMatch[], startTime: string): HistoricalFootballMatch[] {
  const cutoff = Date.parse(startTime)
  const seen = new Set<string>()
  return history
    .filter((match) => {
      const kickoff = Date.parse(match.kickoffAt)
      return Boolean(
        match.id && !seen.has(match.id) && Number.isFinite(kickoff) &&
        (!Number.isFinite(cutoff) || kickoff < cutoff) &&
        Number.isFinite(match.homeGoals) && Number.isFinite(match.awayGoals),
      )
    })
    .sort((left, right) => Date.parse(left.kickoffAt) - Date.parse(right.kickoffAt))
    .filter((match) => {
      if (seen.has(match.id)) return false
      seen.add(match.id)
      return true
    })
}

function resultForTeam(match: HistoricalFootballMatch, teamId: string): "win" | "loss" | "draw" | null {
  if (match.homeTeamId === teamId) {
    if (match.homeGoals === match.awayGoals) return "draw"
    return match.homeGoals > match.awayGoals ? "win" : "loss"
  }
  if (match.awayTeamId === teamId) {
    if (match.homeGoals === match.awayGoals) return "draw"
    return match.awayGoals > match.homeGoals ? "win" : "loss"
  }
  return null
}

function teamHistory(history: HistoricalFootballMatch[], teamId: string): HistoricalFootballMatch[] {
  return history.filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId)
}

/**
 * NFL preseason uses a bounded team-strength signal rather than the generic
 * team Elo path. It deliberately downweights recent exhibition results and
 * leaves player/coach inputs unavailable until verified internal research or
 * an optional external context feed supplies them.
 */
function derivedStrength(history: HistoricalFootballMatch[], teamId: string): number | null {
  const matches = teamHistory(history, teamId).slice(-16)
  if (matches.length === 0) return null
  const weighted = matches.reduce((total, match, index) => {
    const result = resultForTeam(match, teamId)
    if (!result) return total
    const outcome = result === "win" ? 1 : result === "draw" ? 0.5 : 0
    const recency = 0.55 + ((index + 1) / matches.length) * 0.45
    return total + outcome * recency
  }, 0)
  const denominator = matches.reduce((total, _match, index) => total + 0.55 + ((index + 1) / matches.length) * 0.45, 0)
  return Math.max(20, Math.min(80, 50 + ((weighted / denominator) - 0.5) * 55))
}

function preseasonForm(history: HistoricalFootballMatch[], teamId: string): number | null {
  const matches = teamHistory(history, teamId).filter((match) => match.isPreseason === true).slice(-4)
  if (matches.length === 0) return null
  const total = matches.reduce((sum, match) => {
    const result = resultForTeam(match, teamId)
    return sum + (result === "win" ? 1 : result === "draw" ? 0 : -1)
  }, 0)
  return total / matches.length
}

function restDays(history: HistoricalFootballMatch[], teamId: string, startTime: string): number | null {
  const start = Date.parse(startTime)
  if (!Number.isFinite(start)) return null
  const last = teamHistory(history, teamId).at(-1)
  if (!last) return null
  const kickoff = Date.parse(last.kickoffAt)
  if (!Number.isFinite(kickoff)) return null
  return Math.max(0, Math.min(21, Math.round((start - kickoff) / 86_400_000)))
}

function quarterbackSnapshot(
  context: NflPreseasonTeamContext | undefined,
  slot: keyof NflQuarterbackRoom,
): NflQuarterbackRoom["qb1"] {
  const current = context?.quarterbacks?.[slot]
  const useLegacyQb1 = slot === "qb1"
  return {
    status: quarterBackStatus(current?.status ?? (useLegacyQb1 ? context?.quarterbackStatus : undefined)),
    projectedSnaps: finiteNumber(current?.projectedSnaps ?? (useLegacyQb1 ? context?.projectedStarterSnaps : undefined)),
  }
}

function quarterbackRoom(context: NflPreseasonTeamContext | undefined): NflQuarterbackRoom {
  return {
    qb1: quarterbackSnapshot(context, "qb1"),
    qb2: quarterbackSnapshot(context, "qb2"),
    qb3: quarterbackSnapshot(context, "qb3"),
  }
}

function hasQuarterbackEvidence(context: NflPreseasonTeamContext | undefined): boolean {
  return Object.values(quarterbackRoom(context)).some((quarterback) => (
    quarterback.status !== "unknown" || quarterback.projectedSnaps !== null
  ))
}

function quarterbackSignal(context: NflPreseasonTeamContext | undefined): number {
  const room = quarterbackRoom(context)
  const statusValue = (status: NflQuarterbackStatus) => status === "confirmed" ? 0.55 : status === "expected" ? 0.25 : status === "unstable" ? -0.55 : 0
  const weights: Record<keyof NflQuarterbackRoom, number> = { qb1: 0.62, qb2: 0.26, qb3: 0.12 }
  return (Object.keys(room) as Array<keyof NflQuarterbackRoom>).reduce((total, slot) => {
    const quarterback = room[slot]
    const snapsValue = quarterback.projectedSnaps === null ? 0 : Math.max(-0.2, Math.min(0.7, quarterback.projectedSnaps / 110))
    return total + (statusValue(quarterback.status) + snapsValue) * weights[slot]
  }, 0)
}

function depthSignal(context: NflPreseasonTeamContext | undefined): number {
  const depth = depthChart(context?.depthChart)
  return depth === "stable" ? 0.35 : depth === "thin" ? -0.35 : 0
}

function hasExternalContext(context: NflPreseasonTeamContext | undefined): boolean {
  if (!context) return false
  return boundedStrength(context.strengthRating) !== null ||
    hasQuarterbackEvidence(context) ||
    depthChart(context.depthChart) !== "unknown" ||
    ["rosterChangeScore", "injuryImpact", "coachPreseasonTendency", "previousSeasonEfficiency", "strengthOfSchedule", "rookieOrNewStaff", "preseasonForm"]
      .some((field) => signedValue(context[field as keyof NflPreseasonTeamContext]) !== null)
    || boundedRestDays(context.restDays) !== null
}

function signalStrength(
  kind: NflPreseasonPresentationSignalKind,
  difference: number,
): NflPreseasonPresentationSignal["strength"] {
  const absolute = Math.abs(difference)
  if (kind === "rest") {
    if (absolute < 1) return "tiny"
    if (absolute < 3) return "small"
    if (absolute < 5) return "moderate"
    return "strong"
  }
  if (absolute < 0.16) return "tiny"
  if (absolute < 0.42) return "small"
  if (absolute < 0.85) return "moderate"
  return "strong"
}

function presentationSignal(
  kind: NflPreseasonPresentationSignalKind,
  homeValue: number | null,
  awayValue: number | null,
  allowOneSidedAdverse = false,
): NflPreseasonPresentationSignal | null {
  let difference: number | null = null
  if (homeValue !== null && awayValue !== null) difference = homeValue - awayValue
  else if (allowOneSidedAdverse && homeValue !== null && homeValue < 0) difference = homeValue
  else if (allowOneSidedAdverse && awayValue !== null && awayValue < 0) difference = -awayValue
  // Unknown opposition never creates a positive advantage. A one-sided
  // signal is allowed only for a confirmed adverse condition such as QB OUT.
  if (difference === null || difference === 0) return null
  return {
    kind,
    favoredSide: difference > 0 ? "home" : "away",
    strength: signalStrength(kind, difference),
  }
}

function logistic(value: number): number {
  return 1 / (1 + Math.exp(-value))
}

function probabilityCoverage(
  history: HistoricalFootballMatch[],
  homeContext: NflPreseasonTeamContext | undefined,
  awayContext: NflPreseasonTeamContext | undefined,
  nflContextCoverage = 0,
): number {
  const derivedGroups = [
    history.length > 0,
    Boolean(homeContext && hasExternalContext(homeContext)),
    Boolean(awayContext && hasExternalContext(awayContext)),
  ].filter(Boolean).length
  return Math.round(Math.min(1, 0.22 + derivedGroups * 0.22 + Math.max(0, Math.min(1, nflContextCoverage)) * 0.3) * 1_000) / 1_000
}

/** Missing data can never create a positive edge; a confirmed adverse fact may still apply a penalty. */
function featureDifference(
  home: number | null,
  away: number | null,
  allowOneSidedAdverse = false,
): number | "unavailable" {
  let difference: number | null = null
  if (home !== null && away !== null) difference = home - away
  else if (allowOneSidedAdverse && home !== null && home < 0) difference = home
  else if (allowOneSidedAdverse && away !== null && away < 0) difference = -away
  return difference === null ? "unavailable" : Math.round(difference * 1_000) / 1_000
}

function weightedDifference(value: number | "unavailable", weight: number): number {
  return value === "unavailable" ? 0 : value * weight
}

export function calculateNflPreseasonForecast(input: NflPreseasonCalculationInput): NflPreseasonForecast {
  const history = stableHistory(input.history, input.startTime)
  const homeContext = input.context?.home
  const awayContext = input.context?.away
  const contextFacts = [...(input.contextFacts ?? [])]
  const homeDerivedStrength = derivedStrength(history, input.homeTeam.id)
  const awayDerivedStrength = derivedStrength(history, input.awayTeam.id)
  const homeStrength = boundedStrength(homeContext?.strengthRating) ?? homeDerivedStrength
  const awayStrength = boundedStrength(awayContext?.strengthRating) ?? awayDerivedStrength
  if (homeStrength === null && awayStrength === null && !hasExternalContext(homeContext) && !hasExternalContext(awayContext)) {
    throw new Error("nfl_preseason_statistical_data_unavailable")
  }

  const homeRest = boundedRestDays(homeContext?.restDays) ?? restDays(history, input.homeTeam.id, input.startTime)
  const awayRest = boundedRestDays(awayContext?.restDays) ?? restDays(history, input.awayTeam.id, input.startTime)
  const homeForm = signedValue(homeContext?.preseasonForm) ?? preseasonForm(history, input.homeTeam.id)
  const awayForm = signedValue(awayContext?.preseasonForm) ?? preseasonForm(history, input.awayTeam.id)
  const homeQuarterbacks = quarterbackRoom(homeContext)
  const awayQuarterbacks = quarterbackRoom(awayContext)
  const homeQuarterbackValue = hasQuarterbackEvidence(homeContext) ? quarterbackSignal(homeContext) : null
  const awayQuarterbackValue = hasQuarterbackEvidence(awayContext) ? quarterbackSignal(awayContext) : null
  const homeDepthValue = depthChart(homeContext?.depthChart) === "unknown" ? null : depthSignal(homeContext)
  const awayDepthValue = depthChart(awayContext?.depthChart) === "unknown" ? null : depthSignal(awayContext)
  const homeRoster = signedValue(homeContext?.rosterChangeScore)
  const awayRoster = signedValue(awayContext?.rosterChangeScore)
  const homeInjuries = signedValue(homeContext?.injuryImpact)
  const awayInjuries = signedValue(awayContext?.injuryImpact)
  const homeCoachTendency = signedValue(homeContext?.coachPreseasonTendency)
  const awayCoachTendency = signedValue(awayContext?.coachPreseasonTendency)
  const homePreviousEfficiency = signedValue(homeContext?.previousSeasonEfficiency)
  const awayPreviousEfficiency = signedValue(awayContext?.previousSeasonEfficiency)
  const homeScheduleStrength = signedValue(homeContext?.strengthOfSchedule)
  const awayScheduleStrength = signedValue(awayContext?.strengthOfSchedule)
  const homeRookieOrNewStaff = signedValue(homeContext?.rookieOrNewStaff)
  const awayRookieOrNewStaff = signedValue(awayContext?.rookieOrNewStaff)
  const quarterbackAvailability = featureDifference(homeQuarterbackValue, awayQuarterbackValue, true)
  const quarterbackPlayingTime = featureDifference(
    homeQuarterbacks.qb1.projectedSnaps,
    awayQuarterbacks.qb1.projectedSnaps,
  )
  const depthChartStrength = featureDifference(homeDepthValue, awayDepthValue, true)
  const injuryImpact = featureDifference(homeInjuries, awayInjuries, true)
  const rosterContinuity = featureDifference(homeRoster, awayRoster, true)
  const coachingPreseasonTendency = featureDifference(homeCoachTendency, awayCoachTendency, true)
  const previousSeasonStrength = featureDifference(homePreviousEfficiency, awayPreviousEfficiency)
  const preseasonFormDifference = featureDifference(homeForm, awayForm)
  const restDifference = featureDifference(homeRest, awayRest)
  const baseStrengthDifference = featureDifference(homeStrength, awayStrength)
  const scheduleStrengthDifference = featureDifference(homeScheduleStrength, awayScheduleStrength)
  const rookieOrNewStaffDifference = featureDifference(homeRookieOrNewStaff, awayRookieOrNewStaff)
  const availableDifferences = [
    baseStrengthDifference,
    restDifference,
    preseasonFormDifference,
    quarterbackAvailability,
    depthChartStrength,
    rosterContinuity,
    injuryImpact,
    coachingPreseasonTendency,
    previousSeasonStrength,
    scheduleStrengthDifference,
    rookieOrNewStaffDifference,
  ].filter((value) => value !== "unavailable")
  if (availableDifferences.length === 0) throw new Error("nfl_preseason_statistical_data_unavailable")
  const score =
    weightedDifference(baseStrengthDifference, 0.075) +
    0.16 + // verified home designation, intentionally small in preseason
    weightedDifference(restDifference, 0.025) +
    weightedDifference(preseasonFormDifference, 0.12) + // exhibition form is deliberately low-weight
    weightedDifference(quarterbackAvailability, 0.75) +
    weightedDifference(depthChartStrength, 0.55) +
    weightedDifference(rosterContinuity, 0.38) +
    weightedDifference(injuryImpact, 0.55) +
    weightedDifference(coachingPreseasonTendency, 0.42) +
    weightedDifference(previousSeasonStrength, 0.44) +
    weightedDifference(scheduleStrengthDifference, 0.2) +
    weightedDifference(rookieOrNewStaffDifference, 0.24)
  const coverage = probabilityCoverage(history, homeContext, awayContext, input.contextCoverage)
  const unregularizedHomeProbability = Math.max(0.12, Math.min(0.88, logistic(score) * 0.76 + 0.12))
  const homeProbability = 0.5 + (unregularizedHomeProbability - 0.5) * (0.35 + coverage * 0.65)
  const sources = [
    ...(input.historicalSources?.length
      ? input.historicalSources
      : history.length > 0
        ? [{ source: "completed NFL schedule", detail: "team results and event dates" }]
        : []),
    ...(hasExternalContext(homeContext) || hasExternalContext(awayContext)
      ? [{ source: input.context?.source?.trim() || "NFL preseason context feed", detail: "verified NFL team and preseason context signals" }]
      : []),
  ]
  const presentationSignals = [
    presentationSignal("quarterback", homeQuarterbackValue, awayQuarterbackValue, true),
    presentationSignal("depth-chart", homeDepthValue, awayDepthValue, true),
    presentationSignal("rest", homeRest, awayRest),
    presentationSignal("roster", homeRoster, awayRoster, true),
    presentationSignal("injuries", homeInjuries, awayInjuries, true),
    presentationSignal("coach-tendency", homeCoachTendency, awayCoachTendency, true),
    presentationSignal("previous-season-efficiency", homePreviousEfficiency, awayPreviousEfficiency),
    presentationSignal("strength-of-schedule", homeScheduleStrength, awayScheduleStrength),
    presentationSignal("preseason-form", homeForm, awayForm),
    presentationSignal("rookie-or-new-staff", homeRookieOrNewStaff, awayRookieOrNewStaff),
  ].filter((signal): signal is NflPreseasonPresentationSignal => signal !== null)
  const probabilities = roundToHundred([
    { key: input.homeTeam.name, value: homeProbability * 100 },
    { key: input.awayTeam.name, value: (1 - homeProbability) * 100 },
  ])
  const rawProbabilities = {
    [input.homeTeam.name]: homeProbability * 100,
    [input.awayTeam.name]: (1 - homeProbability) * 100,
  }
  const featureIdForSignal: Record<NflPreseasonPresentationSignalKind, string> = {
    quarterback: "qbAvailabilityDiff",
    "depth-chart": "depthChartStrengthDiff",
    rest: "restDiff",
    roster: "rosterContinuityDiff",
    injuries: "injuryImpactDiff",
    "coach-tendency": "coachingPreseasonTendencyDiff",
    "previous-season-efficiency": "previousSeasonStrengthDiff",
    "strength-of-schedule": "strengthOfSchedule",
    "preseason-form": "preseasonFormDiff",
    "rookie-or-new-staff": "rookieOrNewStaff",
  }
  const signals = presentationSignals.map((signal) => ({
    id: `nfl-preseason:${signal.kind}`,
    featureIds: [featureIdForSignal[signal.kind]],
    favoredSide: signal.favoredSide,
    strength: signal.strength,
  }))
  signals.push({
    id: "nfl-preseason:home-factor",
    featureIds: ["homeAdvantage"],
    favoredSide: "home",
    strength: "small",
  })
  const evidenceIds = [...new Set([
    ...history.map((match) => `history:${match.id}`),
    ...contextFacts.map((fact) => `context:${fact.type}:${fact.team}:${fact.sourceUrl}`),
  ])]
  const historicalEvidenceIds = history.map((match) => `history:${match.id}`)
  const contextEvidenceIds = contextFacts.map((fact) => `context:${fact.type}:${fact.team}:${fact.sourceUrl}`)
  const featureFromDifference = (
    id: string,
    difference: number | "unavailable",
    sourceType: SportModelFeature["sourceType"] = "verified-context",
  ): SportModelFeature => difference === "unavailable"
    ? unavailableSportFeature(id)
    : {
        id,
        value: difference,
        available: true,
        confidence: Math.max(0.1, Math.min(1, input.contextCoverage ?? 0.5)),
        evidenceIds: sourceType === "historical-results" ? historicalEvidenceIds : contextEvidenceIds,
        sourceType,
      }
  const createdAt = new Date().toISOString()
  return {
    eventId: input.eventId,
    home: input.homeTeam.name,
    away: input.awayTeam.name,
    formulaVersion: NFL_PRESEASON_MODEL_VERSION,
    modelVersion: NFL_PRESEASON_MODEL_VERSION,
    calibrationVersion: "uncalibrated-v1",
    sportProfile: "nfl-preseason",
    marketUsed: false,
    probabilities,
    rawProbabilities,
    calibratedProbabilities: rawProbabilities,
    coverage,
    signals,
    evidenceIds,
    createdAt,
    dataSnapshotAt: createdAt,
    features: {
      model: "nfl-preseason-signals",
      historyMatchCount: history.length,
      homeRating: homeStrength === null ? null : Math.round(homeStrength * 20),
      awayRating: awayStrength === null ? null : Math.round(awayStrength * 20),
      homeField: "small",
      restDays: { home: homeRest, away: awayRest },
      quarterback: {
        home: homeQuarterbacks.qb1,
        away: awayQuarterbacks.qb1,
      },
      quarterbacks: { home: homeQuarterbacks, away: awayQuarterbacks },
      depthChart: { home: depthChart(homeContext?.depthChart), away: depthChart(awayContext?.depthChart) },
      rosterChanges: { home: homeRoster, away: awayRoster },
      injuries: { home: homeInjuries, away: awayInjuries },
      coachPreseasonTendency: { home: homeCoachTendency, away: awayCoachTendency },
      previousSeasonEfficiency: { home: homePreviousEfficiency, away: awayPreviousEfficiency },
      strengthOfSchedule: { home: homeScheduleStrength, away: awayScheduleStrength },
      preseasonForm: { home: homeForm, away: awayForm },
      rookieOrNewStaff: { home: homeRookieOrNewStaff, away: awayRookieOrNewStaff },
      qbAvailabilityDiff: quarterbackAvailability,
      qbProjectedPlayingTimeDiff: quarterbackPlayingTime,
      depthChartStrengthDiff: depthChartStrength,
      injuryImpactDiff: injuryImpact,
      rosterContinuityDiff: rosterContinuity,
      coachingPreseasonTendencyDiff: coachingPreseasonTendency,
      previousSeasonStrengthDiff: previousSeasonStrength,
      preseasonFormDiff: preseasonFormDifference,
      restDiff: restDifference,
      homeAdvantage: 0.16,
      featureAvailability: {
        baseStrength: featureFromDifference(
          "baseStrength",
          baseStrengthDifference,
          homeContext?.strengthRating !== undefined && awayContext?.strengthRating !== undefined
            ? "verified-context"
            : "historical-results",
        ),
        qbAvailabilityDiff: featureFromDifference("qbAvailabilityDiff", quarterbackAvailability),
        qbProjectedPlayingTimeDiff: featureFromDifference("qbProjectedPlayingTimeDiff", quarterbackPlayingTime),
        depthChartStrengthDiff: featureFromDifference("depthChartStrengthDiff", depthChartStrength),
        injuryImpactDiff: featureFromDifference("injuryImpactDiff", injuryImpact),
        rosterContinuityDiff: featureFromDifference("rosterContinuityDiff", rosterContinuity),
        coachingPreseasonTendencyDiff: featureFromDifference("coachingPreseasonTendencyDiff", coachingPreseasonTendency),
        previousSeasonStrengthDiff: featureFromDifference("previousSeasonStrengthDiff", previousSeasonStrength),
        preseasonFormDiff: featureFromDifference("preseasonFormDiff", preseasonFormDifference, "historical-results"),
        restDiff: featureFromDifference("restDiff", restDifference, "historical-results"),
        homeAdvantage: {
          id: "homeAdvantage",
          value: 0.16,
          available: true,
          confidence: 1,
          evidenceIds: [`fixture:${input.eventId}`],
          sourceType: "fixture",
        },
      },
      nflContextFacts: contextFacts,
      nflContextCoverage: Math.max(0, Math.min(1, input.contextCoverage ?? 0)),
      nflContextSources: input.contextSources ?? [],
      nflExternalFeedUsed: Boolean(input.externalFeedUsed),
      presentationSignals,
      sources,
    },
  }
}

function contextFromPayload(payload: unknown, eventId: string): NflPreseasonContext | null {
  const record = asRecord(payload)
  const events = asRecord(record.events)
  const candidate = asRecord(events[eventId])
  if (Object.keys(candidate).length > 0) return candidate as NflPreseasonContext
  return record.eventId === eventId ? record as NflPreseasonContext : null
}

type NflRuntimeFeatures = NflPreseasonCalculationInput

interface NflRuntimePrediction extends SportRawPrediction {
  forecast: NflPreseasonForecast
}

function mergeBaselineContext(
  baseline: NflBaselineContext,
  collected: NflPreseasonContextCollection,
): NflPreseasonContextCollection {
  const home = baseline.home || collected.home ? { ...baseline.home, ...collected.home } : undefined
  const away = baseline.away || collected.away ? { ...baseline.away, ...collected.away } : undefined
  const source = [baseline.source, collected.source].filter(Boolean).join(" + ") || undefined
  return {
    ...collected,
    ...(home ? { home } : {}),
    ...(away ? { away } : {}),
    ...(source ? { source } : {}),
  }
}

export class NFLForecastService implements SportForecastModel<
  NflPreseasonHistoricalData,
  NflPreseasonContextCollection,
  NflRuntimeFeatures,
  NflRuntimePrediction
> {
  readonly id = "nfl-preseason-signals"
  readonly modelVersion = NFL_PRESEASON_MODEL_VERSION

  async loadExternalContext(eventId: string, startTime: string): Promise<NflPreseasonContext | null> {
    const url = process.env.CARRY_NFL_PRESEASON_CONTEXT_URL?.trim()
    if (!url) return null
    const cacheKey = `${url}:${eventId}`
    pruneExternalContextCache(Date.now())
    const cached = externalContextCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) return cached.context
    let context: NflPreseasonContext | null = null
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000), 20_000)),
      })
      if (response.ok) context = contextFromPayload(await response.json(), eventId)
    } catch {
      context = null
    }
    externalContextCache.set(cacheKey, {
      expiresAt: Date.now() + Math.min(EXTERNAL_CONTEXT_TTL_MS, nflPreseasonContextTtlMs(startTime)),
      context,
    })
    pruneExternalContextCache(Date.now())
    return context
  }

  async calculate(input: Omit<NflPreseasonCalculationInput, "context"> & { context?: NflPreseasonContext | null }): Promise<NflPreseasonForecast> {
    if (input.context !== undefined) {
      const forecast = calculateNflPreseasonForecast({ ...input, context: input.context })
      nflForecastRuntimeTimings.set(forecast as object, { contextCollectionMs: 0 })
      return forecast
    }

    const externalContext = await this.loadExternalContext(input.eventId, input.startTime)
    const collectedAttempt = await collectNflPreseasonContext({
      eventId: input.eventId,
      home: input.home,
      away: input.away,
      startTime: input.startTime,
      externalContext,
      externalSourceUrl: process.env.CARRY_NFL_PRESEASON_CONTEXT_URL?.trim() || undefined,
    })
    const { context: collected } = rememberVerifiedContext(input.eventId, collectedAttempt, input.startTime)
    console.info("[aicarry:nfl-context]", {
      eventId: input.eventId,
      nflContextCollectionMs: collected.collectionMs,
      nflContextFactsFound: collected.facts.length,
      nflContextConfirmedFacts: collected.facts.filter((fact) => fact.confirmed).length,
      nflContextCoverage: collected.coverage,
      nflContextSources: collected.sources.map((source) => source.url),
      nflExternalFeedUsed: collected.externalFeedUsed,
    })
    const forecast = calculateNflPreseasonForecast({
      ...input,
      context: collected,
      contextFacts: collected.facts,
      contextCoverage: collected.coverage,
      contextSources: collected.sources,
      externalFeedUsed: collected.externalFeedUsed,
    })
    nflForecastRuntimeTimings.set(forecast as object, { contextCollectionMs: collected.collectionMs })
    return forecast
  }

  collectHistoricalData(event: SportModelEvent): Promise<NflPreseasonHistoricalData> {
    return collectNflPreseasonHistoricalData(event)
  }

  async collectContext(event: SportModelEvent): Promise<NflPreseasonContextCollection> {
    const externalContext = await this.loadExternalContext(event.eventId, event.startTime)
    return collectNflPreseasonContext({
      eventId: event.eventId,
      home: event.home,
      away: event.away,
      startTime: event.startTime,
      externalContext,
      externalSourceUrl: process.env.CARRY_NFL_PRESEASON_CONTEXT_URL?.trim() || undefined,
    })
  }

  /** Refreshes the verified context before frozen-cache lookup. */
  async refreshContextSnapshot(event: SportModelEvent): Promise<{ revision: string; changed: boolean }> {
    const collected = await this.collectContext(event)
    const remembered = rememberVerifiedContext(event.eventId, collected, event.startTime)
    return { revision: remembered.revision, changed: remembered.changed }
  }

  buildFeatures(
    event: SportModelEvent,
    historical: NflPreseasonHistoricalData,
    context: NflPreseasonContextCollection,
  ): NflRuntimeFeatures {
    const mergedContext = mergeBaselineContext(historical.baselineContext, context)
    return {
      eventId: event.eventId,
      home: event.home,
      away: event.away,
      startTime: event.startTime,
      homeTeam: historical.home,
      awayTeam: historical.away,
      history: historical.history,
      context: mergedContext,
      contextFacts: mergedContext.facts,
      contextCoverage: mergedContext.coverage,
      contextSources: mergedContext.sources,
      externalFeedUsed: mergedContext.externalFeedUsed,
      historicalSources: historical.sources,
    }
  }

  predict(features: NflRuntimeFeatures): NflRuntimePrediction {
    const forecast = calculateNflPreseasonForecast(features)
    return { probabilities: forecast.rawProbabilities, forecast }
  }

  calibrate(rawPrediction: NflRuntimePrediction): SportRawPrediction {
    return { probabilities: rawPrediction.probabilities }
  }

  buildSignals(_features: NflRuntimeFeatures, prediction: SportRawPrediction): SportModelSignal[] {
    return (prediction as NflRuntimePrediction).forecast.signals
  }

  async calculateEvent(event: SportModelEvent): Promise<{
    forecast: NflPreseasonForecast
    historical: NflPreseasonHistoricalData
  }> {
    const [historical, contextAttempt] = await Promise.all([
      this.collectHistoricalData(event),
      this.collectContext(event),
    ])
    const { context } = rememberVerifiedContext(event.eventId, contextAttempt, event.startTime)
    console.info("[aicarry:nfl-context]", {
      eventId: event.eventId,
      nflContextCollectionMs: context.collectionMs,
      nflContextFactsFound: context.facts.length,
      nflContextConfirmedFacts: context.facts.filter((fact) => fact.confirmed).length,
      nflContextCoverage: context.coverage,
      nflContextSources: context.sources.map((source) => source.url),
      nflExternalFeedUsed: context.externalFeedUsed,
    })
    const features = this.buildFeatures(event, historical, context)
    const raw = this.predict(features)
    const calibrated = await this.calibrate(raw)
    this.buildSignals(features, { ...raw, probabilities: calibrated.probabilities })
    nflForecastRuntimeTimings.set(raw.forecast as object, { contextCollectionMs: context.collectionMs })
    return { forecast: raw.forecast, historical }
  }
}

export const nflForecastService = new NFLForecastService()
