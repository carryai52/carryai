import {
  NFL_PRESEASON_MODEL_VERSION,
  type HistoricalFootballMatch,
  type NflPreseasonForecast,
  type NflPreseasonPresentationSignal,
  type NflPreseasonPresentationSignalKind,
  type NflQuarterbackRoom,
  type NflQuarterbackStatus,
} from "./forecast-engine"

type UnknownRecord = Record<string, unknown>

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
 * leaves player/coach inputs at zero until a verified NFL context feed
 * supplies them.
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
    ["rosterChangeScore", "injuryImpact", "coachPreseasonTendency", "previousSeasonEfficiency", "strengthOfSchedule", "rookieOrNewStaff"]
      .some((field) => signedValue(context[field as keyof NflPreseasonTeamContext]) !== null)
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
): NflPreseasonPresentationSignal | null {
  if (homeValue === null || awayValue === null || homeValue === awayValue) return null
  return {
    kind,
    favoredSide: homeValue > awayValue ? "home" : "away",
    strength: signalStrength(kind, homeValue - awayValue),
  }
}

function logistic(value: number): number {
  return 1 / (1 + Math.exp(-value))
}

function probabilityCoverage(
  history: HistoricalFootballMatch[],
  homeContext: NflPreseasonTeamContext | undefined,
  awayContext: NflPreseasonTeamContext | undefined,
): number {
  const derivedGroups = [
    history.length > 0,
    Boolean(homeContext && hasExternalContext(homeContext)),
    Boolean(awayContext && hasExternalContext(awayContext)),
  ].filter(Boolean).length
  return Math.round(Math.min(1, 0.22 + derivedGroups * 0.22) * 1_000) / 1_000
}

export function calculateNflPreseasonForecast(input: NflPreseasonCalculationInput): NflPreseasonForecast {
  const history = stableHistory(input.history, input.startTime)
  const homeContext = input.context?.home
  const awayContext = input.context?.away
  const homeDerivedStrength = derivedStrength(history, input.homeTeam.id)
  const awayDerivedStrength = derivedStrength(history, input.awayTeam.id)
  const homeStrength = boundedStrength(homeContext?.strengthRating) ?? homeDerivedStrength
  const awayStrength = boundedStrength(awayContext?.strengthRating) ?? awayDerivedStrength
  if (homeStrength === null && awayStrength === null && !hasExternalContext(homeContext) && !hasExternalContext(awayContext)) {
    throw new Error("nfl_preseason_statistical_data_unavailable")
  }

  const resolvedHomeStrength = homeStrength ?? 50
  const resolvedAwayStrength = awayStrength ?? 50
  const homeRest = restDays(history, input.homeTeam.id, input.startTime)
  const awayRest = restDays(history, input.awayTeam.id, input.startTime)
  const homeForm = preseasonForm(history, input.homeTeam.id)
  const awayForm = preseasonForm(history, input.awayTeam.id)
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
  const score =
    (resolvedHomeStrength - resolvedAwayStrength) * 0.075 +
    0.16 + // verified home designation, intentionally small in preseason
    ((homeRest ?? 0) - (awayRest ?? 0)) * 0.025 +
    ((homeForm ?? 0) - (awayForm ?? 0)) * 0.12 + // exhibition form is deliberately low-weight
    ((homeQuarterbackValue ?? 0) - (awayQuarterbackValue ?? 0)) * 0.75 +
    ((homeDepthValue ?? 0) - (awayDepthValue ?? 0)) * 0.55 +
    ((homeRoster ?? 0) - (awayRoster ?? 0)) * 0.38 +
    ((homeInjuries ?? 0) - (awayInjuries ?? 0)) * 0.55 +
    ((homeCoachTendency ?? 0) - (awayCoachTendency ?? 0)) * 0.42 +
    ((homePreviousEfficiency ?? 0) - (awayPreviousEfficiency ?? 0)) * 0.44 +
    ((homeScheduleStrength ?? 0) - (awayScheduleStrength ?? 0)) * 0.2 +
    ((homeRookieOrNewStaff ?? 0) - (awayRookieOrNewStaff ?? 0)) * 0.24
  const homeProbability = Math.max(0.12, Math.min(0.88, logistic(score) * 0.76 + 0.12))
  const sources = [
    ...(history.length > 0 ? [{ source: "TheSportsDB", detail: "completed NFL team results and event dates" }] : []),
    ...(hasExternalContext(homeContext) || hasExternalContext(awayContext)
      ? [{ source: input.context?.source?.trim() || "NFL preseason context feed", detail: "verified quarterback room, depth-chart and team-context signals" }]
      : []),
  ]
  const presentationSignals = [
    presentationSignal("quarterback", homeQuarterbackValue, awayQuarterbackValue),
    presentationSignal("depth-chart", homeDepthValue, awayDepthValue),
    presentationSignal("rest", homeRest, awayRest),
    presentationSignal("roster", homeRoster, awayRoster),
    presentationSignal("injuries", homeInjuries, awayInjuries),
    presentationSignal("coach-tendency", homeCoachTendency, awayCoachTendency),
    presentationSignal("previous-season-efficiency", homePreviousEfficiency, awayPreviousEfficiency),
    presentationSignal("strength-of-schedule", homeScheduleStrength, awayScheduleStrength),
    presentationSignal("preseason-form", homeForm, awayForm),
    presentationSignal("rookie-or-new-staff", homeRookieOrNewStaff, awayRookieOrNewStaff),
  ].filter((signal): signal is NflPreseasonPresentationSignal => signal !== null)
  return {
    eventId: input.eventId,
    home: input.homeTeam.name,
    away: input.awayTeam.name,
    formulaVersion: NFL_PRESEASON_MODEL_VERSION,
    marketUsed: false,
    probabilities: roundToHundred([
      { key: input.homeTeam.name, value: homeProbability * 100 },
      { key: input.awayTeam.name, value: (1 - homeProbability) * 100 },
    ]),
    coverage: probabilityCoverage(history, homeContext, awayContext),
    features: {
      model: "nfl-preseason-signals",
      historyMatchCount: history.length,
      homeRating: Math.round(resolvedHomeStrength * 20),
      awayRating: Math.round(resolvedAwayStrength * 20),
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

export class NFLForecastService {
  async loadContext(eventId: string): Promise<NflPreseasonContext | null> {
    const url = process.env.CARRY_NFL_PRESEASON_CONTEXT_URL?.trim()
    if (!url) return null
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(Math.max(Number(process.env.CARRY_STAT_MODEL_TIMEOUT_MS) || 9_000, 2_000), 20_000)),
      })
      if (!response.ok) return null
      return contextFromPayload(await response.json(), eventId)
    } catch {
      return null
    }
  }

  async calculate(input: Omit<NflPreseasonCalculationInput, "context"> & { context?: NflPreseasonContext | null }): Promise<NflPreseasonForecast> {
    const context = input.context === undefined ? await this.loadContext(input.eventId) : input.context
    return calculateNflPreseasonForecast({ ...input, context })
  }
}

export const nflForecastService = new NFLForecastService()
