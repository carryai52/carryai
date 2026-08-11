import {
  ESPORTS_SERIES_MODEL_VERSION,
  type SportSpecificTeamForecast,
} from "./forecast-engine"
import type { ServerForecastRequest } from "./server-forecast-request"
import type { SportProfileId } from "./sport-profiles"

type EsportsProfile = Extract<SportProfileId, "esports-cs2" | "esports-dota2" | "esports-lol" | "esports-valorant">
type UnknownRecord = Record<string, unknown>

export interface EsportsSeriesForecastInput {
  eventId: string
  sportProfile: EsportsProfile
  home: string
  away: string
  /** Most recent completed series first. */
  homeSeries: readonly boolean[]
  /** Most recent completed series first. */
  awaySeries: readonly boolean[]
}

const profileSlug: Record<EsportsProfile, string> = {
  "esports-cs2": "csgo",
  "esports-dota2": "dota2",
  "esports-lol": "lol",
  "esports-valorant": "valorant",
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function recencyWeightedRate(series: readonly boolean[]): number {
  let wins = 2
  let total = 4
  series.slice(0, 12).forEach((won, index) => {
    const weight = 0.9 ** index
    total += weight
    if (won) wins += weight
  })
  return wins / total
}

function strength(value: number): "tiny" | "small" | "moderate" | "strong" {
  const gap = Math.abs(value)
  return gap >= 0.28 ? "strong" : gap >= 0.18 ? "moderate" : gap >= 0.08 ? "small" : "tiny"
}

/** A game-specific series-form baseline. It deliberately has no home effect. */
export function calculateEsportsSeriesForecast(input: EsportsSeriesForecastInput): SportSpecificTeamForecast {
  if (input.homeSeries.length === 0 || input.awaySeries.length === 0) {
    throw new Error(`${input.sportProfile.replace(/-/gu, "_")}_statistical_data_unavailable`)
  }
  const homeRate = recencyWeightedRate(input.homeSeries)
  const awayRate = recencyWeightedRate(input.awaySeries)
  const separation = homeRate - awayRate
  const historyMatchCount = input.homeSeries.length + input.awaySeries.length
  const coverage = Math.round(Math.min(1, Math.min(input.homeSeries.length, input.awaySeries.length) / 10) * 1_000) / 1_000
  // Sparse histories shrink to an even matchup instead of turning one win
  // versus one loss into an unjustified 70%+ claim.
  const effectiveSeparation = separation * coverage
  const homeRaw = clamp(1 / (1 + Math.exp(-effectiveSeparation * 5)), 0.18, 0.82)
  const homeProbability = Math.round(homeRaw * 100)
  const awayProbability = 100 - homeProbability
  const favoredSide = homeProbability === awayProbability ? "neutral" : homeProbability > awayProbability ? "home" : "away"
  const probabilities = { [input.home]: homeProbability, [input.away]: awayProbability }
  const evidenceIds = ["pandascore:home-series", "pandascore:away-series"]
  return {
    eventId: input.eventId,
    home: input.home,
    away: input.away,
    formulaVersion: ESPORTS_SERIES_MODEL_VERSION,
    modelVersion: ESPORTS_SERIES_MODEL_VERSION,
    calibrationVersion: `uncalibrated:${ESPORTS_SERIES_MODEL_VERSION}`,
    sportProfile: input.sportProfile,
    marketUsed: false,
    probabilities,
    rawProbabilities: probabilities,
    calibratedProbabilities: probabilities,
    coverage,
    signals: [{
      id: "esports:recent-form",
      featureIds: ["recentForm"],
      favoredSide,
      strength: strength(effectiveSeparation),
    }],
    evidenceIds,
    createdAt: new Date().toISOString(),
    dataSnapshotAt: new Date().toISOString(),
    features: {
      model: "esports-series-form",
      historyMatchCount,
      homeRating: Math.round(homeRate * 1_000) / 10,
      awayRating: Math.round(awayRate * 1_000) / 10,
      sportProfile: input.sportProfile,
      featureAvailability: {
        recentForm: {
          id: "recentForm",
          value: Math.round(effectiveSeparation * 1_000) / 1_000,
          available: true,
          confidence: coverage,
          evidenceIds,
          sourceType: "historical-results",
        },
      },
      sources: [{ source: "PandaScore", detail: "completed series before the scheduled match" }],
    },
  }
}

function pandascoreKeys(): string[] {
  const keys: string[] = []
  for (let index = 1; index <= 10; index++) {
    const value = process.env[index === 1 ? "PANDASCORE_KEY" : `PANDASCORE_KEY_${index}`]?.trim()
    if (value) keys.push(value)
  }
  return keys
}

async function pandaRequest(path: string, deadline: number): Promise<unknown> {
  let lastError: unknown = new Error("PANDASCORE_KEY is not configured")
  for (const key of pandascoreKeys()) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) throw new DOMException("PandaScore forecast timed out", "TimeoutError")
    try {
      const response = await fetch(`https://api.pandascore.co${path}`, {
        headers: { Authorization: `Bearer ${key}` },
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(8_000, remainingMs)),
      })
      if (response.ok) return response.json()
      lastError = new Error(`PandaScore ${response.status}`)
      if (![401, 403, 429].includes(response.status)) break
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

function normalized(value: unknown): string {
  return String(value ?? "").normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en").replace(/[^a-z0-9\p{L}]+/gu, " ").trim()
}

async function teamId(slug: string, teamName: string, deadline: number): Promise<string> {
  const payload = await pandaRequest(`/${slug}/teams?search[name]=${encodeURIComponent(teamName)}&per_page=20`, deadline)
  if (!Array.isArray(payload)) throw new Error("pandascore_team_search_unavailable")
  const expected = normalized(teamName)
  const candidates = payload.flatMap((value): UnknownRecord[] => value && typeof value === "object" && !Array.isArray(value) ? [value as UnknownRecord] : [])
  const exact = candidates.find((team) => normalized(team.name) === expected || normalized(team.acronym) === expected)
  const selected = exact ?? candidates.find((team) => normalized(team.name).startsWith(`${expected} `))
  const id = selected?.id
  if (typeof id !== "string" && typeof id !== "number") throw new Error("pandascore_team_not_found")
  return String(id)
}

async function completedSeries(slug: string, id: string, deadline: number): Promise<boolean[]> {
  const payload = await pandaRequest(`/${slug}/matches?filter[opponent_id]=${encodeURIComponent(id)}&filter[status]=finished&sort=-begin_at&per_page=12`, deadline)
  if (!Array.isArray(payload)) throw new Error("pandascore_history_unavailable")
  return payload.flatMap((value): boolean[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return []
    const match = value as UnknownRecord
    const winner = match.winner && typeof match.winner === "object" && !Array.isArray(match.winner)
      ? (match.winner as UnknownRecord).id
      : match.winner_id
    if (typeof winner !== "string" && typeof winner !== "number") return []
    return [String(winner) === id]
  })
}

export class EsportsForecastService {
  async calculate(request: ServerForecastRequest, sportProfile: EsportsProfile): Promise<SportSpecificTeamForecast> {
    const slug = profileSlug[sportProfile]
    const deadline = Date.now() + 8_000
    const [homeId, awayId] = await Promise.all([teamId(slug, request.home, deadline), teamId(slug, request.away, deadline)])
    const [homeSeries, awaySeries] = await Promise.all([
      completedSeries(slug, homeId, deadline),
      completedSeries(slug, awayId, deadline),
    ])
    return calculateEsportsSeriesForecast({
      eventId: request.eventId,
      sportProfile,
      home: request.home,
      away: request.away,
      homeSeries,
      awaySeries,
    })
  }
}

export const esportsForecastService = new EsportsForecastService()
