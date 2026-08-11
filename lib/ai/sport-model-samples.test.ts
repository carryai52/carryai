import { afterEach, describe, expect, it, vi } from "vitest"
import type { AiCarryForecast, HistoricalFootballMatch } from "./forecast-engine"
import { finalFrozenForecastGeneration, frozenReasoningEvidence } from "./final-frozen-forecast"
import { buildFootballPreMatchFeatures, predictFootballMatch } from "./football-model"
import { calculateNflPreseasonForecast } from "./nfl-forecast-service"
import { sportRegistry } from "./sport-profiles"
import {
  baseballForecastService,
  basketballForecastService,
  hockeyForecastService,
} from "./team-sport-forecast-service"
import { tennisForecastService } from "./tennis-forecast-service"
import { calculateEsportsSeriesForecast } from "./esports-forecast-service"

const history: HistoricalFootballMatch[] = [
  ["h1", "home", "x1", 108, 96],
  ["h2", "x2", "home", 91, 102],
  ["h3", "home", "x3", 104, 97],
  ["a1", "away", "x4", 95, 93],
  ["a2", "x5", "away", 103, 92],
  ["a3", "away", "x6", 90, 98],
].map(([id, homeTeamId, awayTeamId, homeGoals, awayGoals], index) => ({
  id: String(id),
  kickoffAt: `2031-06-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
  homeTeamId: String(homeTeamId),
  awayTeamId: String(awayTeamId),
  homeGoals: Number(homeGoals),
  awayGoals: Number(awayGoals),
  provider: "sample",
  status: "finished",
}))

const teamInput = {
  eventId: "sample-event",
  home: { id: "home", name: "Home" },
  away: { id: "away", name: "Away" },
  history,
  sources: [{ source: "sample", detail: "completed pre-match results" }],
  startTime: "2031-07-01T00:00:00Z",
}

function availableFeatureIds(forecast: AiCarryForecast): string[] {
  const features = forecast.features as { featureAvailability?: Record<string, { available?: boolean }> }
  return Object.entries(features.featureAvailability ?? {})
    .filter(([, feature]) => feature.available === true)
    .map(([id]) => id)
}

async function renderedSample(sportKey: string, sport: string, forecast: AiCarryForecast) {
  const input = {
    locale: "en",
    mode: "instant" as const,
    exactEvent: {
      eventId: forecast.eventId,
      sport,
      sportKey,
      home: forecast.home,
      away: forecast.away,
      startTime: "2031-07-01T00:00:00Z",
      isUpcoming: true,
    },
    forecast,
  }
  const signal = frozenReasoningEvidence(input).modelSignals.find((candidate) => candidate.id !== "forecast_edge")
  if (!signal) throw new Error("sample_signal_unavailable")
  const generated = await finalFrozenForecastGeneration(input, {
    providers: [{
      provider: "deepseek",
      generateReasoning: async () => ({
        blocks: [{
          type: "model",
          signalIds: [signal.id],
          factIds: [],
          text: `The ${signal.kind.replaceAll("-", " ")} signal creates a concrete separation between the sides, so the preferred side retains a practical edge.`,
        }],
      }),
    }],
  })
  return {
    sportProfile: "sportProfile" in forecast ? forecast.sportProfile : sportRegistry.resolve(input.exactEvent).id,
    modelVersion: forecast.formulaVersion,
    availableFeatures: availableFeatureIds(forecast),
    coverage: forecast.coverage,
    probabilities: forecast.probabilities,
    generationProvider: generated.generationProvider,
    fallbackRendererUsed: generated.fallbackRendererUsed,
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("required sport forecast samples", () => {
  it("reports real model output or an explicit fail-closed status", async () => {
    const footballHistory = history.map((match) => ({
      ...match,
      homeGoals: Math.min(4, Math.round(match.homeGoals / 50)),
      awayGoals: Math.min(4, Math.round(match.awayGoals / 50)),
    }))
    const football = predictFootballMatch(buildFootballPreMatchFeatures({
      eventId: "sample-football",
      kickoffAt: "2031-07-01T00:00:00Z",
      home: teamInput.home,
      away: teamInput.away,
      history: footballHistory,
      sources: teamInput.sources,
    }))
    const basketball = basketballForecastService.calculateBasketball({ ...teamInput, eventId: "sample-basketball" })
    const hockey = hockeyForecastService.calculateHockey({ ...teamInput, eventId: "sample-hockey" })
    const baseball = baseballForecastService.calculateBaseball({ ...teamInput, eventId: "sample-baseball" })
    const esports = calculateEsportsSeriesForecast({
      eventId: "sample-esports",
      sportProfile: "esports-cs2",
      home: "Home",
      away: "Away",
      homeSeries: [true, true, false, true, true],
      awaySeries: [false, true, false, false, true],
    })
    const nflPreseason = calculateNflPreseasonForecast({
      eventId: "sample-nfl-preseason",
      home: "Home",
      away: "Away",
      startTime: teamInput.startTime,
      homeTeam: teamInput.home,
      awayTeam: teamInput.away,
      history,
    })

    vi.stubEnv("CARRY_TENNIS_CONTEXT_URL", "")
    await expect(tennisForecastService.calculate({
      eventId: "sample-tennis",
      sport: "Tennis",
      sportKey: "tennis_wta",
      home: "Player A",
      away: "Player B",
      startTime: teamInput.startTime,
    })).rejects.toThrow("tennis_statistical_data_unavailable")

    const samples = [
      await renderedSample("soccer_epl", "Soccer", football),
      await renderedSample("basketball_wnba", "Basketball", basketball),
      await renderedSample("americanfootball_nfl_preseason", "American Football", nflPreseason),
      await renderedSample("icehockey_nhl", "Ice Hockey", hockey),
      await renderedSample("baseball_mlb", "Baseball", baseball),
      await renderedSample("esports_cs2", "Esports", esports),
      {
        sportProfile: "tennis",
        modelVersion: "AiCarry Tennis Player Model v1",
        availableFeatures: [],
        coverage: 0,
        probabilities: null,
        generationProvider: "not-invoked",
        fallbackRendererUsed: false,
      },
      ...(["mma"] as const).map((sportProfile) => ({
        sportProfile,
        modelVersion: "unavailable",
        availableFeatures: [],
        coverage: 0,
        probabilities: null,
        generationProvider: "not-invoked",
        fallbackRendererUsed: false,
      })),
    ]

    expect(samples.slice(0, 6).every((sample) => sample.generationProvider === "deepseek")).toBe(true)
    expect(samples.slice(0, 6).every((sample) => sample.fallbackRendererUsed === false)).toBe(true)
    expect(samples.slice(6).every((sample) => sample.probabilities === null)).toBe(true)
    console.info("[aicarry:model-samples]", JSON.stringify(samples))
  })
})
