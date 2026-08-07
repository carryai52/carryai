import { describe, expect, it, vi } from "vitest"
import { finalFrozenForecastGeneration, isValidFrozenForecastRender } from "./final-frozen-forecast"

const input = {
  locale: "ru",
  exactEvent: {
    eventId: "wnba-fever-aces",
    sport: "basketball",
    sportKey: "basketball_wnba",
    home: "Indiana Fever",
    away: "Las Vegas Aces",
    startTime: "2031-08-19T12:00:00Z",
    isUpcoming: true,
  },
  forecast: {
    eventId: "wnba-fever-aces",
    home: "Indiana Fever",
    away: "Las Vegas Aces",
    formulaVersion: "AiCarry Statistical Rating Model v2" as const,
    marketUsed: false as const,
    probabilities: { "Indiana Fever": 61, "Las Vegas Aces": 39 },
    coverage: 0.4,
    features: {
      model: "elo-rating" as const,
      historyMatchCount: 12,
      homeRating: 1535,
      awayRating: 1490,
      sources: [],
    },
  },
}

describe("final frozen forecast generation", () => {
  it("renders immutable server probabilities when DeepSeek times out", async () => {
    const generateReasoning = vi.fn(async () => {
      throw new DOMException("generation timed out", "AbortError")
    })

    const result = await finalFrozenForecastGeneration({
      ...input,
      verifiedFacts: ["В подтверждённой истории Indiana Fever: Indiana Fever — Chicago Sky 91:84"],
    }, { generateReasoning })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.generationTimedOut).toBe(true)
    expect(result.answer).toContain("Я считаю, что победит Indiana Fever.")
    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
    expect(result.answer).toContain("Indiana Fever — Chicago Sky 91:84")
  })

  it("passes no sports tools to final frozen generation", async () => {
    const generateReasoning = vi.fn(async (request: { system: string; prompt: string }) => {
      expect(request).not.toHaveProperty("tools")
      return "• Indiana Fever лучше использует домашнюю площадку."
    })

    const result = await finalFrozenForecastGeneration(input, { generateReasoning })

    expect(generateReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("Indiana Fever лучше использует домашнюю площадку")
  })

  it("keeps the server verdict and percentages immutable when wording is unsafe", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => "• Las Vegas Aces 99% по данным API.",
    })

    expect(result.answer).toContain("**Indiana Fever 61% — Las Vegas Aces 39%**")
    expect(result.answer).not.toContain("99%")
    expect(isValidFrozenForecastRender(input, result.answer)).toBe(true)
  })
})
