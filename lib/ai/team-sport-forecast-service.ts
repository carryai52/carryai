import {
  BASEBALL_MODEL_VERSION,
  BASKETBALL_MODEL_VERSION,
  CRICKET_ODI_MODEL_VERSION,
  CRICKET_T20_MODEL_VERSION,
  CRICKET_TEST_MODEL_VERSION,
  HANDBALL_MODEL_VERSION,
  HOCKEY_MODEL_VERSION,
  NFL_REGULAR_MODEL_VERSION,
  RUGBY_MODEL_VERSION,
  VOLLEYBALL_MODEL_VERSION,
  type HistoricalFootballMatch,
  type SportSpecificModelVersion,
  type SportSpecificTeamForecast,
} from "./forecast-engine"
import {
  collectTheSportsDbTeamHistory,
  collectTheSportsDbTeamScheduleContext,
  type TeamHistoricalData,
  type TeamScheduleContext,
} from "./team-history-provider"
import {
  unavailableSportFeature,
  type SportForecastModel,
  type SportModelEvent,
  type SportModelFeature,
  type SportModelSignal,
  type SportRawPrediction,
} from "./sport-forecast-model"
import { historicalMatchBelongsToSport } from "./sport-history-classification"

export type TeamModelSport =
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

export interface TeamSportForecastInput {
  eventId: string
  sport?: TeamModelSport
  home: { id: string; name: string }
  away: { id: string; name: string }
  history: HistoricalFootballMatch[]
  sources: Array<{ source: string; detail: string }>
  startTime?: string
  scheduleContext?: TeamScheduleContext
}

interface TeamSummary {
  matches: number
  wins: number
  draws: number
  scored: number
  allowed: number
  margin: number
  opponentAdjustedMargin: number | null
  homeMargin: number | null
  awayMargin: number | null
  paceProxy: number
  restDays: number | null
  winRate: number
  drawRate: number
  evidenceIds: string[]
}

interface TeamModelDefinition {
  sportProfile: TeamModelSport
  model: SportSpecificTeamForecast["features"]["model"]
  version: SportSpecificModelVersion
  homeAdvantage: number
  minimumMatches: number
  advancedUnavailable: readonly string[]
  usedSignalFeatures: readonly TeamSignalFeatureId[]
  acceptsHistory?(match: HistoricalFootballMatch): boolean
  predict(home: TeamSummary, away: TeamSummary): number | { home: number; draw: number; away: number }
}

type TeamSignalFeatureId =
  | "modelStrength"
  | "opponentAdjustedRating"
  | "recentForm"
  | "scoringFor"
  | "scoringAgainst"
  | "homeField"
  | "homeAwaySplit"
  | "rest"
  | "pace"
  | "drawRate"

interface FeatureCoverageGroup {
  weight: number
  anyOf: readonly string[]
}

/**
 * Coverage describes which sport-specific information groups were actually
 * available. These are not prediction coefficients: history depth continues
 * to affect feature confidence and shrinkage separately.
 */
const SPORT_FEATURE_COVERAGE: Readonly<Record<TeamModelSport, readonly FeatureCoverageGroup[]>> = {
  basketball: [
    { weight: 0.2, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["offensiveRating", "scoringFor"] },
    { weight: 0.15, anyOf: ["defensiveRating", "scoringAgainst"] },
    { weight: 0.2, anyOf: ["playerAvailability"] },
    { weight: 0.1, anyOf: ["rest"] },
    { weight: 0.1, anyOf: ["lineup"] },
    { weight: 0.1, anyOf: ["homeField", "homeAwaySplit"] },
  ],
  "american-football": [
    { weight: 0.2, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["scoringFor", "offensiveEfficiency", "epa"] },
    { weight: 0.15, anyOf: ["scoringAgainst", "defensiveEfficiency"] },
    { weight: 0.2, anyOf: ["quarterback"] },
    { weight: 0.1, anyOf: ["injuries"] },
    { weight: 0.1, anyOf: ["rest"] },
    { weight: 0.1, anyOf: ["homeField", "weather"] },
  ],
  hockey: [
    { weight: 0.15, anyOf: ["modelStrength", "recentForm"] },
    { weight: 0.15, anyOf: ["scoringFor"] },
    { weight: 0.15, anyOf: ["scoringAgainst"] },
    { weight: 0.15, anyOf: ["fiveOnFiveXg"] },
    { weight: 0.2, anyOf: ["goalie"] },
    { weight: 0.1, anyOf: ["specialTeams"] },
    { weight: 0.05, anyOf: ["injuries"] },
    { weight: 0.05, anyOf: ["rest", "travel", "homeField"] },
  ],
  baseball: [
    { weight: 0.15, anyOf: ["scoringFor"] },
    { weight: 0.1, anyOf: ["scoringAgainst"] },
    { weight: 0.25, anyOf: ["startingPitcher"] },
    { weight: 0.15, anyOf: ["bullpen"] },
    { weight: 0.1, anyOf: ["lineup"] },
    { weight: 0.1, anyOf: ["platoon"] },
    { weight: 0.075, anyOf: ["park", "weather"] },
    { weight: 0.075, anyOf: ["rest", "homeField"] },
  ],
  rugby: [
    { weight: 0.25, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["recentForm"] },
    { weight: 0.15, anyOf: ["scoringFor"] },
    { weight: 0.15, anyOf: ["scoringAgainst"] },
    { weight: 0.15, anyOf: ["lineup"] },
    { weight: 0.1, anyOf: ["rest", "travel"] },
    { weight: 0.05, anyOf: ["homeField", "weather"] },
  ],
  volleyball: [
    { weight: 0.25, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["recentForm"] },
    { weight: 0.15, anyOf: ["scoringFor", "scoringAgainst"] },
    { weight: 0.15, anyOf: ["serveEfficiency"] },
    { weight: 0.15, anyOf: ["receptionEfficiency"] },
    { weight: 0.1, anyOf: ["lineup"] },
    { weight: 0.05, anyOf: ["rest", "homeField"] },
  ],
  handball: [
    { weight: 0.2, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["scoringFor"] },
    { weight: 0.15, anyOf: ["scoringAgainst"] },
    { weight: 0.2, anyOf: ["goalkeeper"] },
    { weight: 0.15, anyOf: ["lineup"] },
    { weight: 0.1, anyOf: ["rest", "travel"] },
    { weight: 0.05, anyOf: ["homeField"] },
  ],
  "cricket-t20": cricketCoverageGroups(),
  "cricket-odi": cricketCoverageGroups(),
  "cricket-test": cricketCoverageGroups(),
}

function cricketCoverageGroups(): readonly FeatureCoverageGroup[] {
  return [
    { weight: 0.25, anyOf: ["modelStrength", "opponentAdjustedRating"] },
    { weight: 0.15, anyOf: ["scoringFor"] },
    { weight: 0.15, anyOf: ["scoringAgainst"] },
    { weight: 0.1, anyOf: ["recentForm"] },
    { weight: 0.1, anyOf: ["lineup"] },
    { weight: 0.1, anyOf: ["venue", "pitch"] },
    { weight: 0.05, anyOf: ["rest"] },
    { weight: 0.05, anyOf: ["toss"] },
    { weight: 0.05, anyOf: ["homeField"] },
  ]
}

function sportSpecificCoverage(
  sport: TeamModelSport,
  features: Readonly<Record<string, { available: boolean }>>,
): number {
  const covered = SPORT_FEATURE_COVERAGE[sport].reduce((sum, group) => (
    group.anyOf.some((featureId) => features[featureId]?.available) ? sum + group.weight : sum
  ), 0)
  return Math.round(clamp(covered, 0, 1) * 1_000) / 1_000
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value))
}

function validHistory(history: readonly HistoricalFootballMatch[], before?: string): HistoricalFootballMatch[] {
  const cutoff = before && Number.isFinite(Date.parse(before)) ? Date.parse(before) : Number.POSITIVE_INFINITY
  const seen = new Set<string>()
  return history
    .filter((match) => (
      Boolean(match.id && match.homeTeamId && match.awayTeamId) &&
      match.homeTeamId !== match.awayTeamId &&
      Number.isFinite(match.homeGoals) &&
      Number.isFinite(match.awayGoals) &&
      Number.isFinite(Date.parse(match.kickoffAt)) &&
      Date.parse(match.kickoffAt) < cutoff
    ))
    .sort((left, right) => Date.parse(right.kickoffAt) - Date.parse(left.kickoffAt))
    .filter((match) => {
      if (seen.has(match.id)) return false
      seen.add(match.id)
      return true
    })
}

function summarizeTeam(history: readonly HistoricalFootballMatch[], teamId: string): TeamSummary {
  const matches = history.filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId).slice(0, 12)
  let weightTotal = 0
  let wins = 0
  let draws = 0
  let scored = 0
  let allowed = 0
  let opponentAdjustedMargin = 0
  let opponentAdjustedWeight = 0
  let homeMargin = 0
  let homeWeight = 0
  let awayMargin = 0
  let awayWeight = 0
  let paceProxy = 0
  const averageMarginFor = (candidateId: string, excludedMatchId: string): number | null => {
    const candidateMatches = history.filter((match) => (
      match.id !== excludedMatchId && (match.homeTeamId === candidateId || match.awayTeamId === candidateId)
    ))
    if (candidateMatches.length === 0) return null
    return candidateMatches.reduce((sum, match) => {
      const candidateHome = match.homeTeamId === candidateId
      return sum + (candidateHome ? match.homeGoals - match.awayGoals : match.awayGoals - match.homeGoals)
    }, 0) / candidateMatches.length
  }
  for (const [index, match] of matches.entries()) {
    const weight = Math.exp(-index / 6)
    const home = match.homeTeamId === teamId
    const teamScore = home ? match.homeGoals : match.awayGoals
    const opponentScore = home ? match.awayGoals : match.homeGoals
    const opponentId = home ? match.awayTeamId : match.homeTeamId
    const margin = teamScore - opponentScore
    weightTotal += weight
    scored += teamScore * weight
    allowed += opponentScore * weight
    const opponentMargin = averageMarginFor(opponentId, match.id)
    if (opponentMargin !== null) {
      opponentAdjustedMargin += (margin - opponentMargin) * weight
      opponentAdjustedWeight += weight
    }
    paceProxy += ((teamScore + opponentScore) / 2) * weight
    if (home) {
      homeMargin += margin * weight
      homeWeight += weight
    } else {
      awayMargin += margin * weight
      awayWeight += weight
    }
    const teamWon = match.outcome === "home"
      ? home
      : match.outcome === "away"
        ? !home
        : match.outcome === "draw"
          ? false
          : teamScore > opponentScore
    const matchDrawn = match.outcome === "draw" || (match.outcome === undefined && teamScore === opponentScore)
    if (teamWon) wins += weight
    else if (matchDrawn) draws += weight
  }
  if (weightTotal === 0) {
    return {
      matches: 0, wins: 0, draws: 0, scored: 0, allowed: 0, margin: 0,
      opponentAdjustedMargin: null, homeMargin: null, awayMargin: null, paceProxy: 0, restDays: null,
      winRate: 0, drawRate: 0, evidenceIds: [],
    }
  }
  const scoredAverage = scored / weightTotal
  const allowedAverage = allowed / weightTotal
  return {
    matches: matches.length,
    wins,
    draws,
    scored: scoredAverage,
    allowed: allowedAverage,
    margin: scoredAverage - allowedAverage,
    opponentAdjustedMargin: opponentAdjustedWeight > 0 ? opponentAdjustedMargin / opponentAdjustedWeight : null,
    homeMargin: homeWeight > 0 ? homeMargin / homeWeight : null,
    awayMargin: awayWeight > 0 ? awayMargin / awayWeight : null,
    paceProxy: paceProxy / weightTotal,
    restDays: null,
    winRate: (wins + draws * 0.5) / weightTotal,
    drawRate: draws / weightTotal,
    evidenceIds: matches.map((match) => `history:${match.id}`),
  }
}

function roundProbabilityVector(entries: Array<[string, number]>): Record<string, number> {
  const positive = entries.map(([label, value]) => [label, Math.max(0, value)] as const)
  const total = positive.reduce((sum, [, value]) => sum + value, 0)
  if (total <= 0) throw new Error("sport_probability_invalid")
  const normalized = positive.map(([label, value]) => ({ label, value: value / total * 100 }))
  const floors = normalized.map((entry) => ({ ...entry, rounded: Math.floor(entry.value), fraction: entry.value % 1 }))
  let remainder = 100 - floors.reduce((sum, entry) => sum + entry.rounded, 0)
  floors.sort((left, right) => right.fraction - left.fraction)
  for (let index = 0; index < floors.length && remainder > 0; index += 1, remainder -= 1) floors[index].rounded += 1
  return Object.fromEntries(floors.map((entry) => [entry.label, entry.rounded]))
}

function poissonProbability(lambda: number, goals: number): number {
  let factorial = 1
  for (let value = 2; value <= goals; value += 1) factorial *= value
  return Math.exp(-lambda) * lambda ** goals / factorial
}

function distributionOutcomeProbabilities(
  homeExpected: number,
  awayExpected: number,
  maximum: number,
): { home: number; draw: number; away: number } {
  let home = 0
  let draw = 0
  let away = 0
  let retainedMass = 0
  for (let homeScore = 0; homeScore <= maximum; homeScore += 1) {
    const homeProbability = poissonProbability(homeExpected, homeScore)
    for (let awayScore = 0; awayScore <= maximum; awayScore += 1) {
      const probability = homeProbability * poissonProbability(awayExpected, awayScore)
      retainedMass += probability
      if (homeScore > awayScore) home += probability
      else if (homeScore === awayScore) draw += probability
      else away += probability
    }
  }
  if (retainedMass <= 0) throw new Error("sport_probability_invalid")
  return { home: home / retainedMass, draw: draw / retainedMass, away: away / retainedMass }
}

function distributionWinProbability(homeExpected: number, awayExpected: number, maximum: number): number {
  const outcomes = distributionOutcomeProbabilities(homeExpected, awayExpected, maximum)
  return clamp(outcomes.home + outcomes.draw * 0.5, 0.08, 0.92)
}

function preciseProbabilityVector(entries: Array<[string, number]>): Record<string, number> {
  const positive = entries.map(([label, value]) => [label, Math.max(0, value)] as const)
  const total = positive.reduce((sum, [, value]) => sum + value, 0)
  if (total <= 0) throw new Error("sport_probability_invalid")
  return Object.fromEntries(positive.map(([label, value]) => [label, value / total * 100]))
}

function signalStrength(delta: number): SportModelSignal["strength"] {
  const absolute = Math.abs(delta)
  if (absolute >= 1.25) return "strong"
  if (absolute >= 0.65) return "moderate"
  if (absolute >= 0.25) return "small"
  return "tiny"
}

function availableFeature(
  id: string,
  value: number,
  confidence: number,
  evidenceIds: string[],
  sourceType: SportModelFeature["sourceType"] = "historical-results",
): SportModelFeature {
  return { id, value, available: true, confidence, evidenceIds, sourceType }
}

function createForecast(input: TeamSportForecastInput, definition: TeamModelDefinition): SportSpecificTeamForecast {
  const history = validHistory(input.history, input.startTime)
    .filter((match) => definition.acceptsHistory?.(match) ?? true)
  const home = { ...summarizeTeam(history, input.home.id), restDays: input.scheduleContext?.homeRestDays ?? null }
  const away = { ...summarizeTeam(history, input.away.id), restDays: input.scheduleContext?.awayRestDays ?? null }
  if (home.matches < definition.minimumMatches || away.matches < definition.minimumMatches) {
    throw new Error(`${definition.sportProfile.replace(/-/gu, "_")}_statistical_data_unavailable`)
  }

  const confidence = Math.round(clamp(Math.min(home.matches, away.matches) / 10, 0, 1) * 1_000) / 1_000
  const evidenceIds = [...new Set([...home.evidenceIds, ...away.evidenceIds])]
  const strengthDelta = home.margin - away.margin
  const formDelta = home.winRate - away.winRate
  const opponentAdjustedDelta = home.opponentAdjustedMargin !== null && away.opponentAdjustedMargin !== null
    ? home.opponentAdjustedMargin - away.opponentAdjustedMargin
    : null
  const splitDelta = home.homeMargin !== null && away.awayMargin !== null ? home.homeMargin - away.awayMargin : null
  const restDelta = home.restDays !== null && away.restDays !== null ? home.restDays - away.restDays : null
  const initialPrediction = definition.predict(home, away)
  // Sparse recent windows must not create 85-90% claims before calibration.
  // This is sample-size regularization toward an uninformative prior, not a
  // bookmaker prior and not a substitute for the learned calibration layer.
  const shrinkWeight = 0.35 + confidence * 0.65
  const prediction = typeof initialPrediction === "number"
    ? 0.5 + (initialPrediction - 0.5) * shrinkWeight
    : {
        home: 1 / 3 + (initialPrediction.home - 1 / 3) * shrinkWeight,
        draw: 1 / 3 + (initialPrediction.draw - 1 / 3) * shrinkWeight,
        away: 1 / 3 + (initialPrediction.away - 1 / 3) * shrinkWeight,
      }
  const probabilityEntries: Array<[string, number]> = typeof prediction === "number"
    ? [[input.home.name, prediction], [input.away.name, 1 - prediction]]
    : [
        [input.home.name, prediction.home],
        ["Draw", prediction.draw],
        [input.away.name, prediction.away],
      ]
  const rawProbabilities = preciseProbabilityVector(probabilityEntries)
  const probabilities = roundProbabilityVector(probabilityEntries)

  const featureAvailability: SportSpecificTeamForecast["features"]["featureAvailability"] = {
    modelStrength: availableFeature("modelStrength", Math.abs(strengthDelta), confidence, evidenceIds),
    opponentAdjustedRating: opponentAdjustedDelta === null
      ? unavailableSportFeature("opponentAdjustedRating")
      : availableFeature("opponentAdjustedRating", opponentAdjustedDelta, confidence, evidenceIds),
    recentForm: availableFeature("recentForm", formDelta, confidence, evidenceIds),
    scoringFor: availableFeature("scoringFor", home.scored - away.scored, confidence, evidenceIds),
    scoringAgainst: availableFeature("scoringAgainst", away.allowed - home.allowed, confidence, evidenceIds),
    homeField: availableFeature("homeField", definition.homeAdvantage, 1, [`fixture:${input.eventId}`], "fixture"),
    homeAwaySplit: splitDelta === null
      ? unavailableSportFeature("homeAwaySplit")
      : availableFeature("homeAwaySplit", splitDelta, confidence, evidenceIds),
    rest: restDelta === null
      ? unavailableSportFeature("rest")
      : availableFeature("rest", restDelta, 0.9, input.scheduleContext?.evidenceIds ?? [], "verified-context"),
  }
  if (definition.sportProfile === "basketball") {
    featureAvailability.pace = availableFeature("pace", (home.paceProxy + away.paceProxy) / 2, confidence, evidenceIds)
  }
  if (definition.sportProfile === "cricket-test") {
    featureAvailability.drawRate = availableFeature("drawRate", (home.drawRate + away.drawRate) / 2, confidence, evidenceIds)
  }
  for (const id of definition.advancedUnavailable) featureAvailability[id] = unavailableSportFeature(id)
  const featureCoverage = sportSpecificCoverage(definition.sportProfile, featureAvailability)

  const signalValues: Record<TeamSignalFeatureId, { suffix: string; value: number | null; directional: boolean }> = {
    modelStrength: { suffix: "model-strength", value: strengthDelta, directional: true },
    opponentAdjustedRating: { suffix: "opponent-adjusted-strength", value: opponentAdjustedDelta, directional: true },
    recentForm: { suffix: "recent-form", value: formDelta * 1.5, directional: true },
    scoringFor: { suffix: "scoring-for", value: home.scored - away.scored, directional: true },
    scoringAgainst: { suffix: "scoring-against", value: away.allowed - home.allowed, directional: true },
    homeField: { suffix: "home-factor", value: definition.homeAdvantage, directional: true },
    homeAwaySplit: { suffix: "home-away-split", value: splitDelta, directional: true },
    rest: { suffix: "rest", value: restDelta, directional: true },
    pace: { suffix: "pace", value: featureAvailability.pace?.value ?? null, directional: false },
    drawRate: { suffix: "draw-rate", value: featureAvailability.drawRate?.value ?? null, directional: false },
  }
  const signals = definition.usedSignalFeatures.flatMap((featureId): SportModelSignal[] => {
    const signal = signalValues[featureId]
    if (signal.value === null || !featureAvailability[featureId]?.available) return []
    const favoredSide = featureId === "homeField"
      ? "home"
      : !signal.directional || signal.value === 0
        ? "neutral"
        : signal.value > 0 ? "home" : "away"
    return [{
      id: `${definition.sportProfile}:${signal.suffix}`,
      featureIds: [featureId],
      favoredSide,
      strength: featureId === "homeField"
        ? definition.homeAdvantage >= 0.18 ? "small" : "tiny"
        : signalStrength(signal.value),
    }]
  })
  const createdAt = new Date().toISOString()

  return {
    eventId: input.eventId,
    home: input.home.name,
    away: input.away.name,
    formulaVersion: definition.version,
    modelVersion: definition.version,
    calibrationVersion: "uncalibrated-v1",
    sportProfile: definition.sportProfile,
    marketUsed: false,
    probabilities,
    rawProbabilities,
    calibratedProbabilities: rawProbabilities,
    coverage: featureCoverage,
    signals,
    evidenceIds,
    createdAt,
    dataSnapshotAt: createdAt,
    features: {
      model: definition.model,
      historyMatchCount: history.length,
      homeRating: Math.round((100 + home.margin) * 10) / 10,
      awayRating: Math.round((100 + away.margin) * 10) / 10,
      homeAdvantage: definition.homeAdvantage,
      sportProfile: definition.sportProfile,
      featureAvailability,
      sources: input.sources,
    },
  }
}

const definitions = {
  basketball: {
    sportProfile: "basketball",
    model: "basketball-margin",
    version: BASKETBALL_MODEL_VERSION,
    homeAdvantage: 0.18,
    minimumMatches: 3,
    advancedUnavailable: ["offensiveRating", "defensiveRating", "playerAvailability", "lineup"],
    usedSignalFeatures: ["modelStrength", "opponentAdjustedRating", "recentForm", "homeField", "homeAwaySplit", "rest", "pace"],
    predict: (home: TeamSummary, away: TeamSummary) => {
      const split = home.homeMargin !== null && away.awayMargin !== null ? home.homeMargin - away.awayMargin : 0
      const rest = home.restDays !== null && away.restDays !== null ? clamp(home.restDays - away.restDays, -4, 4) : 0
      const opponentAdjusted = home.opponentAdjustedMargin !== null && away.opponentAdjustedMargin !== null
        ? home.opponentAdjustedMargin - away.opponentAdjustedMargin
        : 0
      const paceScale = clamp(Math.sqrt(Math.max(60, (home.paceProxy + away.paceProxy) / 2) / 100), 0.8, 1.2)
      const expectedMargin = opponentAdjusted * 0.5 +
        (home.margin - away.margin) * 0.3 + split * 0.2
      return clamp(sigmoid(expectedMargin / (11 * paceScale) + (home.winRate - away.winRate) * 0.45 + rest * 0.03 + 0.18), 0.08, 0.92)
    },
  },
  nfl: {
    sportProfile: "american-football",
    model: "nfl-regular-margin",
    version: NFL_REGULAR_MODEL_VERSION,
    homeAdvantage: 0.16,
    minimumMatches: 3,
    advancedUnavailable: ["quarterback", "epa", "injuries", "weather"],
    usedSignalFeatures: ["opponentAdjustedRating", "recentForm", "homeField", "rest"],
    // Unknown season type is not regular season. The provider mapping must
    // positively identify a regular-season row before it may enter this model.
    acceptsHistory: (match: HistoricalFootballMatch) => match.isPreseason === false,
    predict: (home: TeamSummary, away: TeamSummary) => {
      const rest = home.restDays !== null && away.restDays !== null ? clamp(home.restDays - away.restDays, -4, 4) : 0
      const opponentAdjusted = home.opponentAdjustedMargin !== null && away.opponentAdjustedMargin !== null
        ? home.opponentAdjustedMargin - away.opponentAdjustedMargin
        : 0
      return clamp(sigmoid(opponentAdjusted / 14 + (home.winRate - away.winRate) * 0.6 + rest * 0.025 + 0.16), 0.08, 0.92)
    },
  },
  hockey: {
    sportProfile: "hockey",
    model: "hockey-goal-distribution",
    version: HOCKEY_MODEL_VERSION,
    homeAdvantage: 0.07,
    minimumMatches: 3,
    advancedUnavailable: ["fiveOnFiveXg", "goalie", "specialTeams", "travel", "injuries"],
    usedSignalFeatures: ["scoringFor", "scoringAgainst", "homeField"],
    predict: (home: TeamSummary, away: TeamSummary) => distributionWinProbability(
      clamp((home.scored + away.allowed) / 2 * 1.04, 0.5, 7),
      clamp((away.scored + home.allowed) / 2, 0.5, 7),
      12,
    ),
  },
  baseball: {
    sportProfile: "baseball",
    model: "baseball-run-distribution",
    version: BASEBALL_MODEL_VERSION,
    homeAdvantage: 0.035,
    minimumMatches: 3,
    advancedUnavailable: ["startingPitcher", "bullpen", "platoon", "lineup", "park", "weather"],
    usedSignalFeatures: ["scoringFor", "scoringAgainst", "homeField"],
    predict: (home: TeamSummary, away: TeamSummary) => distributionWinProbability(
      clamp((home.scored + away.allowed) / 2 * 1.02, 0.5, 12),
      clamp((away.scored + home.allowed) / 2, 0.5, 12),
      20,
    ),
  },
  rugby: {
    sportProfile: "rugby",
    model: "rugby-margin",
    version: RUGBY_MODEL_VERSION,
    homeAdvantage: 0.14,
    minimumMatches: 3,
    advancedUnavailable: ["lineup", "rest", "travel", "weather"],
    usedSignalFeatures: ["modelStrength", "recentForm", "homeField"],
    predict: (home: TeamSummary, away: TeamSummary) => clamp(sigmoid((home.margin - away.margin) / 15 + (home.winRate - away.winRate) * 0.6 + 0.14), 0.08, 0.92),
  },
  volleyball: {
    sportProfile: "volleyball",
    model: "volleyball-set",
    version: VOLLEYBALL_MODEL_VERSION,
    homeAdvantage: 0.1,
    minimumMatches: 3,
    advancedUnavailable: ["lineup", "serveEfficiency", "receptionEfficiency", "rest"],
    usedSignalFeatures: ["modelStrength", "recentForm", "homeField"],
    predict: (home: TeamSummary, away: TeamSummary) => {
      const setProbability = clamp(sigmoid((home.winRate - away.winRate) * 1.6 + (home.margin - away.margin) / 5 + 0.1), 0.08, 0.92)
      const loseSet = 1 - setProbability
      return clamp(setProbability ** 3 * (1 + 3 * loseSet + 6 * loseSet ** 2), 0.08, 0.92)
    },
  },
  handball: {
    sportProfile: "handball",
    model: "handball-goal",
    version: HANDBALL_MODEL_VERSION,
    homeAdvantage: 0.14,
    minimumMatches: 3,
    advancedUnavailable: ["lineup", "goalkeeper", "rest", "travel"],
    usedSignalFeatures: ["scoringFor", "scoringAgainst", "homeField"],
    predict: (home: TeamSummary, away: TeamSummary) => distributionOutcomeProbabilities(
      clamp((home.scored + away.allowed) / 2 * 1.025, 12, 45),
      clamp((away.scored + home.allowed) / 2, 12, 45),
      65,
    ),
  },
} satisfies Record<string, TeamModelDefinition>

function cricketDefinition(format: "t20" | "odi" | "test"): TeamModelDefinition {
  const test = format === "test"
  const sport = `cricket-${format}` as const
  const acceptsHistory = (match: HistoricalFootballMatch): boolean => (
    historicalMatchBelongsToSport(match, sport)
    && (!test || match.outcome === "home" || match.outcome === "draw" || match.outcome === "away")
  )
  return {
    sportProfile: `cricket-${format}`,
    model: `cricket-${format}-${test ? "outcome" : "form"}`,
    version: format === "t20" ? CRICKET_T20_MODEL_VERSION : format === "odi" ? CRICKET_ODI_MODEL_VERSION : CRICKET_TEST_MODEL_VERSION,
    homeAdvantage: 0.08,
    minimumMatches: 3,
    advancedUnavailable: ["lineup", "venue", "pitch", "toss", "rest"],
    usedSignalFeatures: test ? ["recentForm", "homeField", "drawRate"] : ["recentForm", "homeField"],
    acceptsHistory,
    predict: (home, away) => {
      const homeShare = clamp(sigmoid((home.winRate - away.winRate) * 2 + 0.08), 0.08, 0.92)
      if (!test) return homeShare
      const observedDraw = clamp((home.drawRate + away.drawRate) / 2, 0.08, 0.45)
      return { home: homeShare * (1 - observedDraw), draw: observedDraw, away: (1 - homeShare) * (1 - observedDraw) }
    },
  } as TeamModelDefinition
}

function definitionForSport(sport: TeamModelSport): TeamModelDefinition {
  const definition = sport === "cricket-t20"
    ? cricketDefinition("t20")
    : sport === "cricket-odi"
      ? cricketDefinition("odi")
      : sport === "cricket-test"
        ? cricketDefinition("test")
        : sport === "american-football"
          ? definitions.nfl
          : definitions[sport as keyof typeof definitions]
  if (!definition) throw new Error(`${sport.replace(/-/gu, "_")}_statistical_data_unavailable`)
  return definition
}

export class TeamSportForecastService {
  calculate(input: TeamSportForecastInput & { sport: TeamModelSport }): SportSpecificTeamForecast {
    return createForecast(input, definitionForSport(input.sport))
  }
}

export class BasketballForecastService {
  calculateBasketball(input: Omit<TeamSportForecastInput, "sport">): SportSpecificTeamForecast {
    return createForecast(input, definitions.basketball)
  }
}

export class NflRegularForecastService {
  calculateNfl(input: Omit<TeamSportForecastInput, "sport">): SportSpecificTeamForecast {
    return createForecast(input, definitions.nfl)
  }
}

export class HockeyForecastService {
  calculateHockey(input: Omit<TeamSportForecastInput, "sport">): SportSpecificTeamForecast {
    return createForecast(input, definitions.hockey)
  }
}

export class BaseballForecastService {
  calculateBaseball(input: Omit<TeamSportForecastInput, "sport">): SportSpecificTeamForecast {
    return createForecast(input, definitions.baseball)
  }
}

export const basketballForecastService = new BasketballForecastService()
export const nflRegularForecastService = new NflRegularForecastService()
export const hockeyForecastService = new HockeyForecastService()
export const baseballForecastService = new BaseballForecastService()
export const teamSportForecastService = new TeamSportForecastService()

type TeamRuntimeContext = TeamScheduleContext

interface TeamRuntimeFeatures extends TeamSportForecastInput {
  sport: TeamModelSport
}

interface TeamRuntimePrediction extends SportRawPrediction {
  forecast: SportSpecificTeamForecast
}

/**
 * Executable implementation of the common model contract for team-history
 * baselines. Every phase is invoked explicitly; unsupported live inputs stay
 * unavailable and the LLM never participates in prediction.
 */
export class TeamHistorySportForecastModel implements SportForecastModel<
  TeamHistoricalData,
  TeamRuntimeContext,
  TeamRuntimeFeatures,
  TeamRuntimePrediction
> {
  readonly id: string
  readonly modelVersion: SportSpecificModelVersion

  constructor(readonly sport: TeamModelSport) {
    const definition = definitionForSport(sport)
    this.id = definition.model
    this.modelVersion = definition.version
  }

  collectHistoricalData(event: SportModelEvent): Promise<TeamHistoricalData> {
    return collectTheSportsDbTeamHistory(event)
  }

  collectContext(event: SportModelEvent): Promise<TeamRuntimeContext> {
    return collectTheSportsDbTeamScheduleContext(event)
  }

  buildFeatures(
    event: SportModelEvent,
    historical: TeamHistoricalData,
    context: TeamRuntimeContext,
  ): TeamRuntimeFeatures {
    return {
      eventId: event.eventId,
      sport: this.sport,
      home: historical.home,
      away: historical.away,
      history: historical.history,
      sources: historical.sources,
      startTime: event.startTime,
      scheduleContext: context,
    }
  }

  predict(features: TeamRuntimeFeatures): TeamRuntimePrediction {
    const forecast = teamSportForecastService.calculate(features)
    return { probabilities: forecast.probabilities, forecast }
  }

  calibrate(rawPrediction: TeamRuntimePrediction): SportRawPrediction {
    // Durable sport/league calibration is applied by model-store after this
    // raw prediction. Keeping this phase explicit prevents calibration from
    // being confused with a market prior.
    return { probabilities: rawPrediction.probabilities }
  }

  buildSignals(
    _features: TeamRuntimeFeatures,
    prediction: SportRawPrediction,
  ): SportModelSignal[] {
    const runtime = prediction as TeamRuntimePrediction
    return runtime.forecast.signals
  }

  async calculate(event: SportModelEvent): Promise<{
    forecast: SportSpecificTeamForecast
    historical: TeamHistoricalData
  }> {
    const [historical, context] = await Promise.all([
      this.collectHistoricalData(event),
      this.collectContext(event),
    ])
    const features = this.buildFeatures(event, historical, context)
    const raw = this.predict(features)
    const calibrated = await this.calibrate(raw)
    this.buildSignals(features, { ...raw, probabilities: calibrated.probabilities })
    return { forecast: raw.forecast, historical }
  }
}

export const teamHistorySportForecastModels: Record<TeamModelSport, TeamHistorySportForecastModel> = {
  basketball: new TeamHistorySportForecastModel("basketball"),
  "american-football": new TeamHistorySportForecastModel("american-football"),
  hockey: new TeamHistorySportForecastModel("hockey"),
  baseball: new TeamHistorySportForecastModel("baseball"),
  "cricket-t20": new TeamHistorySportForecastModel("cricket-t20"),
  "cricket-odi": new TeamHistorySportForecastModel("cricket-odi"),
  "cricket-test": new TeamHistorySportForecastModel("cricket-test"),
  rugby: new TeamHistorySportForecastModel("rugby"),
  volleyball: new TeamHistorySportForecastModel("volleyball"),
  handball: new TeamHistorySportForecastModel("handball"),
}
