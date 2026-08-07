export const STATISTICAL_FOOTBALL_MODEL_VERSION = "AiCarry Statistical Football Model v2" as const

const DAY_MS = 86_400_000
const ELO_BASE = 1_500
const DEFAULT_ELO_HOME_ADVANTAGE = 50
const ELO_K = 24
const FORM_HALF_LIFE_DAYS = 45
const MAX_GOALS = 10

export interface FootballTeam {
  id: string
  name: string
}

/** A completed fixture known before the match being forecast. */
export interface HistoricalFootballMatch {
  id: string
  kickoffAt: string
  homeTeamId: string
  awayTeamId: string
  homeGoals: number
  awayGoals: number
  homeTeamName?: string
  awayTeamName?: string
  provider?: string
  status?: string
  leagueId?: string | number | null
  season?: number | null
  competition?: string | null
  isPreseason?: boolean
}

/**
 * This number is produced on the server from confirmed availability and player
 * data. It is deliberately not an LLM input.
 */
export interface ServerLineupImpact {
  homeAbsenceImpact?: number
  awayAbsenceImpact?: number
  confirmed: boolean
}

export interface FootballPreMatchInput {
  eventId: string
  kickoffAt: string
  home: FootballTeam
  away: FootballTeam
  history: HistoricalFootballMatch[]
  leagueId?: string | number | null
  lineupImpact?: ServerLineupImpact
  sources?: Array<{ source: string; detail: string }>
}

export interface TeamPreMatchMetrics {
  elo: number
  ratingDelta: number
  weightedMatches: number
  attackStrength: number
  defenceWeakness: number
  form: number
}

export interface FootballPreMatchFeatures {
  eventId: string
  kickoffAt: string
  home: FootballTeam
  away: FootballTeam
  leagueId?: string | number | null
  historyMatchCount: number
  leagueAverageGoals: number
  homeMetrics: TeamPreMatchMetrics
  awayMetrics: TeamPreMatchMetrics
  homeExpectedGoals: number
  awayExpectedGoals: number
  homeAdvantage: number
  homeEloAdvantage: number
  lineupImpact: Required<ServerLineupImpact>
  h2hAdjustment: number
  coverage: number
  sources: Array<{ source: string; detail: string }>
}

export interface GoalOutcomeProbabilities {
  home: number
  draw: number
  away: number
  scoreMatrix: Array<{ homeGoals: number; awayGoals: number; probability: number }>
}

export interface StatisticalFootballForecast {
  eventId: string
  home: string
  away: string
  formulaVersion: typeof STATISTICAL_FOOTBALL_MODEL_VERSION
  marketUsed: false
  probabilities: Record<string, number>
  coverage: number
  expectedGoals: { home: number; away: number }
  likelyScore: { home: number; away: number }
  features: FootballPreMatchFeatures
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function toFinite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function isCompletedBefore(match: HistoricalFootballMatch, cutoff: number): boolean {
  const kickoff = Date.parse(match.kickoffAt)
  return Boolean(
    match.id &&
    match.homeTeamId &&
    match.awayTeamId &&
    match.homeTeamId !== match.awayTeamId &&
    Number.isFinite(kickoff) &&
    kickoff < cutoff &&
    Number.isFinite(match.homeGoals) &&
    Number.isFinite(match.awayGoals) &&
    match.homeGoals >= 0 &&
    match.awayGoals >= 0,
  )
}

function uniqueCompletedHistory(matches: HistoricalFootballMatch[], cutoff: number): HistoricalFootballMatch[] {
  const known = new Set<string>()
  return matches
    .filter((match) => isCompletedBefore(match, cutoff))
    .sort((left, right) => Date.parse(left.kickoffAt) - Date.parse(right.kickoffAt))
    .filter((match) => {
      if (known.has(match.id)) return false
      known.add(match.id)
      return true
    })
}

function expectedHomeResult(homeRating: number, awayRating: number, homeEloAdvantage: number): number {
  return 1 / (1 + 10 ** ((awayRating - homeRating - homeEloAdvantage) / 400))
}

function actualHomeResult(match: HistoricalFootballMatch): number {
  if (match.homeGoals > match.awayGoals) return 1
  if (match.homeGoals < match.awayGoals) return 0
  return 0.5
}

function goalMarginMultiplier(match: HistoricalFootballMatch): number {
  const margin = Math.abs(match.homeGoals - match.awayGoals)
  return 1 + Math.min(0.35, Math.max(0, margin - 1) * 0.08)
}

function observedHomeEloAdvantage(history: HistoricalFootballMatch[]): number {
  if (history.length < 16) return DEFAULT_ELO_HOME_ADVANTAGE
  const homeShare = history.reduce((sum, match) => sum + actualHomeResult(match), 0) / history.length
  if (homeShare <= 0.5 || homeShare >= 0.75) return DEFAULT_ELO_HOME_ADVANTAGE
  return clamp(400 * Math.log10(homeShare / (1 - homeShare)), 15, 95)
}

function observedHomeGoalMultiplier(history: HistoricalFootballMatch[], kickoffMs: number): number {
  if (history.length < 8) return 1
  const homeGoals = weightedAverage(history.map((match) => ({
    value: match.homeGoals,
    weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
  })), 1.25)
  const awayGoals = weightedAverage(history.map((match) => ({
    value: match.awayGoals,
    weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
  })), 1.25)
  return clamp(homeGoals / Math.max(0.3, awayGoals), 0.92, 1.18)
}

function buildEloRatings(history: HistoricalFootballMatch[], homeEloAdvantage: number): Map<string, number> {
  const ratings = new Map<string, number>()
  const ratingFor = (teamId: string) => ratings.get(teamId) ?? ELO_BASE

  for (const match of history) {
    const homeRating = ratingFor(match.homeTeamId)
    const awayRating = ratingFor(match.awayTeamId)
    const expected = expectedHomeResult(homeRating, awayRating, homeEloAdvantage)
    const delta = ELO_K * goalMarginMultiplier(match) * (actualHomeResult(match) - expected)
    ratings.set(match.homeTeamId, homeRating + delta)
    ratings.set(match.awayTeamId, awayRating - delta)
  }
  return ratings
}

function weightedAverage(values: Array<{ value: number; weight: number }>, fallback: number): number {
  const totalWeight = values.reduce((sum, item) => sum + item.weight, 0)
  if (totalWeight <= 0) return fallback
  return values.reduce((sum, item) => sum + item.value * item.weight, 0) / totalWeight
}

function recencyWeight(kickoffMs: number, matchKickoff: number): number {
  const ageDays = Math.max(0, (kickoffMs - matchKickoff) / DAY_MS)
  return 2 ** (-ageDays / FORM_HALF_LIFE_DAYS)
}

function teamMetrics(
  teamId: string,
  history: HistoricalFootballMatch[],
  ratings: Map<string, number>,
  kickoffMs: number,
  leagueAverageGoals: number,
  homeEloAdvantage: number,
): TeamPreMatchMetrics {
  const teamHistory = history.filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId)
  const weightedMatches = teamHistory.reduce((sum, match) => sum + recencyWeight(kickoffMs, Date.parse(match.kickoffAt)), 0)
  const reliability = clamp(weightedMatches / 8, 0, 1)
  const rating = ratings.get(teamId) ?? ELO_BASE

  const scored = weightedAverage(teamHistory.map((match) => ({
    value: match.homeTeamId === teamId ? match.homeGoals : match.awayGoals,
    weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
  })), leagueAverageGoals / 2)
  const conceded = weightedAverage(teamHistory.map((match) => ({
    value: match.homeTeamId === teamId ? match.awayGoals : match.homeGoals,
    weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
  })), leagueAverageGoals / 2)

  const form = weightedAverage(teamHistory.map((match) => {
    const isHome = match.homeTeamId === teamId
    const opponentId = isHome ? match.awayTeamId : match.homeTeamId
    const actual = isHome ? actualHomeResult(match) : 1 - actualHomeResult(match)
    const teamRating = ratings.get(teamId) ?? ELO_BASE
    const opponentRating = ratings.get(opponentId) ?? ELO_BASE
    const expected = isHome
      ? expectedHomeResult(teamRating, opponentRating, homeEloAdvantage)
      : 1 - expectedHomeResult(opponentRating, teamRating, homeEloAdvantage)
    return {
      value: clamp((actual - expected) * 2, -1, 1),
      weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
    }
  }), 0)

  const baselineGoals = Math.max(0.5, leagueAverageGoals / 2)
  const attackStrength = clamp(1 + ((scored / baselineGoals) - 1) * reliability, 0.55, 1.75)
  const defenceWeakness = clamp(1 + ((conceded / baselineGoals) - 1) * reliability, 0.55, 1.75)

  return {
    elo: Math.round(rating),
    ratingDelta: Math.round((rating - ELO_BASE) * 10) / 10,
    weightedMatches: Math.round(weightedMatches * 100) / 100,
    attackStrength: Math.round(attackStrength * 1_000) / 1_000,
    defenceWeakness: Math.round(defenceWeakness * 1_000) / 1_000,
    form: Math.round(form * 1_000) / 1_000,
  }
}

function recentH2hAdjustment(homeId: string, awayId: string, history: HistoricalFootballMatch[], kickoffMs: number): number {
  const h2h = history
    .filter((match) => (
      (match.homeTeamId === homeId && match.awayTeamId === awayId) ||
      (match.homeTeamId === awayId && match.awayTeamId === homeId)
    ))
    .filter((match) => kickoffMs - Date.parse(match.kickoffAt) <= 540 * DAY_MS)
    .slice(-4)

  if (h2h.length < 2) return 0
  const edge = weightedAverage(h2h.map((match) => {
    const homeWon = match.homeGoals > match.awayGoals
    const awayWon = match.homeGoals < match.awayGoals
    const resultForTarget = match.homeTeamId === homeId
      ? homeWon ? 1 : awayWon ? -1 : 0
      : awayWon ? 1 : homeWon ? -1 : 0
    return { value: resultForTarget, weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)) }
  }), 0)
  return Math.round(clamp(edge * 0.02, -0.02, 0.02) * 10_000) / 10_000
}

function roundToHundred(values: Array<{ key: string; value: number }>): Record<string, number> {
  const floors = values.map((item) => ({ ...item, floor: Math.floor(item.value), fraction: item.value - Math.floor(item.value) }))
  let remainder = 100 - floors.reduce((sum, item) => sum + item.floor, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index += 1, remainder -= 1) floors[index].floor += 1
  return Object.fromEntries(floors.map((item) => [item.key, item.floor]))
}

function poissonProbability(goals: number, expectedGoals: number): number {
  let factorial = 1
  for (let value = 2; value <= goals; value += 1) factorial *= value
  return Math.exp(-expectedGoals) * expectedGoals ** goals / factorial
}

/**
 * Converts two server-calculated expected-goal values into 1X2 probabilities.
 * Draw probability is an outcome of the score matrix, never a hand-set range.
 */
export function predictFootballFromExpectedGoals(input: {
  homeExpectedGoals: number
  awayExpectedGoals: number
}): GoalOutcomeProbabilities {
  const homeExpectedGoals = clamp(toFinite(input.homeExpectedGoals, 1.2), 0.2, 4.5)
  const awayExpectedGoals = clamp(toFinite(input.awayExpectedGoals, 1.0), 0.2, 4.5)
  const matrix: GoalOutcomeProbabilities["scoreMatrix"] = []
  let home = 0
  let draw = 0
  let away = 0

  for (let homeGoals = 0; homeGoals <= MAX_GOALS; homeGoals += 1) {
    for (let awayGoals = 0; awayGoals <= MAX_GOALS; awayGoals += 1) {
      const probability = poissonProbability(homeGoals, homeExpectedGoals) * poissonProbability(awayGoals, awayExpectedGoals)
      matrix.push({ homeGoals, awayGoals, probability })
      if (homeGoals > awayGoals) home += probability
      else if (homeGoals < awayGoals) away += probability
      else draw += probability
    }
  }

  const mass = home + draw + away
  const normalized = mass > 0 ? { home: home / mass, draw: draw / mass, away: away / mass } : { home: 1 / 3, draw: 1 / 3, away: 1 / 3 }
  return {
    ...normalized,
    scoreMatrix: matrix.map((score) => ({ ...score, probability: score.probability / mass })),
  }
}

/** Builds every numerical feature on the server from historical match records. */
export function buildFootballPreMatchFeatures(input: FootballPreMatchInput): FootballPreMatchFeatures {
  const kickoffMs = Date.parse(input.kickoffAt)
  if (!input.eventId.trim() || !input.home.id || !input.away.id || input.home.id === input.away.id || !Number.isFinite(kickoffMs)) {
    throw new Error("football_pre_match_input_invalid")
  }

  const history = uniqueCompletedHistory(input.history, kickoffMs)
  const scopedHistory = input.leagueId === undefined || input.leagueId === null
    ? history
    : history.filter((match) => String(match.leagueId ?? "") === String(input.leagueId))
  const modelHistory = scopedHistory.length >= 8 ? scopedHistory : history
  const leagueAverageGoals = clamp(
    weightedAverage(modelHistory.map((match) => ({
      value: match.homeGoals + match.awayGoals,
      weight: recencyWeight(kickoffMs, Date.parse(match.kickoffAt)),
    })), 2.5),
    1.2,
    4.2,
  )
  const homeEloAdvantage = observedHomeEloAdvantage(modelHistory)
  const homeAdvantage = observedHomeGoalMultiplier(modelHistory, kickoffMs)
  const ratings = buildEloRatings(modelHistory, homeEloAdvantage)
  const homeMetrics = teamMetrics(input.home.id, modelHistory, ratings, kickoffMs, leagueAverageGoals, homeEloAdvantage)
  const awayMetrics = teamMetrics(input.away.id, modelHistory, ratings, kickoffMs, leagueAverageGoals, homeEloAdvantage)
  const lineupImpact: Required<ServerLineupImpact> = {
    homeAbsenceImpact: clamp(toFinite(input.lineupImpact?.homeAbsenceImpact), 0, 1),
    awayAbsenceImpact: clamp(toFinite(input.lineupImpact?.awayAbsenceImpact), 0, 1),
    confirmed: input.lineupImpact?.confirmed === true,
  }
  const h2hAdjustment = recentH2hAdjustment(input.home.id, input.away.id, modelHistory, kickoffMs)
  const eloEdge = clamp((homeMetrics.elo + homeEloAdvantage - awayMetrics.elo) / 400, -0.8, 0.8)
  const formEdge = clamp(homeMetrics.form - awayMetrics.form, -1.2, 1.2)
  const homeExpectedGoals = clamp(
    (leagueAverageGoals / 2) * homeMetrics.attackStrength * awayMetrics.defenceWeakness * homeAdvantage *
      Math.exp(eloEdge * 0.16 + formEdge * 0.1 + h2hAdjustment) *
      (1 - lineupImpact.homeAbsenceImpact * 0.2),
    0.25,
    3.8,
  )
  const awayExpectedGoals = clamp(
    (leagueAverageGoals / 2) * awayMetrics.attackStrength * homeMetrics.defenceWeakness *
      Math.exp(-eloEdge * 0.16 - formEdge * 0.1 - h2hAdjustment) *
      (1 - lineupImpact.awayAbsenceImpact * 0.2),
    0.2,
    3.5,
  )
  const teamHistoryCoverage = Math.min(1, (homeMetrics.weightedMatches + awayMetrics.weightedMatches) / 16)
  const coverage = clamp(teamHistoryCoverage * 0.85 + (lineupImpact.confirmed ? 0.15 : 0), 0, 1)

  return {
    eventId: input.eventId.trim(),
    kickoffAt: new Date(kickoffMs).toISOString(),
    home: input.home,
    away: input.away,
    leagueId: input.leagueId,
    historyMatchCount: modelHistory.length,
    leagueAverageGoals: Math.round(leagueAverageGoals * 1_000) / 1_000,
    homeMetrics,
    awayMetrics,
    homeExpectedGoals: Math.round(homeExpectedGoals * 1_000) / 1_000,
    awayExpectedGoals: Math.round(awayExpectedGoals * 1_000) / 1_000,
    homeAdvantage: Math.round(homeAdvantage * 1_000) / 1_000,
    homeEloAdvantage: Math.round(homeEloAdvantage * 1_000) / 1_000,
    lineupImpact,
    h2hAdjustment,
    coverage: Math.round(coverage * 1_000) / 1_000,
    sources: input.sources ?? [],
  }
}

/** Returns the frozen, reproducible football forecast from server-built features. */
export function predictFootballMatch(features: FootballPreMatchFeatures): StatisticalFootballForecast {
  const outcomes = predictFootballFromExpectedGoals({
    homeExpectedGoals: features.homeExpectedGoals,
    awayExpectedGoals: features.awayExpectedGoals,
  })
  const likelyScore = [...outcomes.scoreMatrix]
    .sort((left, right) => right.probability - left.probability)[0]
  const probabilities = roundToHundred([
    { key: features.home.name, value: outcomes.home * 100 },
    { key: "Draw", value: outcomes.draw * 100 },
    { key: features.away.name, value: outcomes.away * 100 },
  ])

  return {
    eventId: features.eventId,
    home: features.home.name,
    away: features.away.name,
    formulaVersion: STATISTICAL_FOOTBALL_MODEL_VERSION,
    marketUsed: false,
    probabilities,
    coverage: features.coverage,
    expectedGoals: { home: features.homeExpectedGoals, away: features.awayExpectedGoals },
    likelyScore: { home: likelyScore.homeGoals, away: likelyScore.awayGoals },
    features,
  }
}

export function isStatisticalFootballForecast(value: unknown): value is StatisticalFootballForecast {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.formulaVersion === STATISTICAL_FOOTBALL_MODEL_VERSION &&
    record.marketUsed === false &&
    typeof record.eventId === "string" &&
    typeof record.home === "string" &&
    typeof record.away === "string" &&
    Boolean(record.probabilities) &&
    typeof record.probabilities === "object" &&
    Boolean(record.features) &&
    typeof record.features === "object"
}
