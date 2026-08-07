import { describe, expect, it, vi } from "vitest"
import {
  buildFrozenForecastPresentation,
  finalFrozenForecastGeneration,
  frozenReasoningPolicyFor,
  isValidFrozenForecastRender,
  renderFrozenForecastFallback,
  type FrozenReasoningOutput,
} from "./final-frozen-forecast"

const input = {
  locale: "en",
  mode: "medium" as const,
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
      featureAvailability: {
        teamStrength: { value: 45, available: true, confidence: 0.5, evidenceIds: ["history:1"] },
      },
      sources: [],
    },
  },
}

function modelBlock(text: string, signalIds = ["base_strength"]): FrozenReasoningOutput {
  return {
    blocks: [{ type: "model", signalIds, factIds: [], text }],
  }
}

describe("final frozen forecast generation", () => {
  it("keeps distinct depth policies", () => {
    expect(frozenReasoningPolicyFor("instant")).toMatchObject({ maxReasoningBlocks: 1, targetWords: [40, 80] })
    expect(frozenReasoningPolicyFor("medium")).toMatchObject({ maxReasoningBlocks: 3, targetWords: [100, 180] })
    expect(frozenReasoningPolicyFor("high")).toMatchObject({ maxReasoningBlocks: 5, targetWords: [180, 300] })
    expect(frozenReasoningPolicyFor("full")).toMatchObject({ maxReasoningBlocks: 8, targetWords: [300, 550] })
  })

  it("accepts structured reasoning by allowed IDs without user-facing provenance prefixes", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever's stronger baseline is the clearest separator in this matchup, which supports the pick.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("stronger baseline")
    expect(result.answer).not.toContain("MODEL:")
    expect(result.answer).toContain("Indiana Fever 61%")
  })

  it("does not depend on the former wording regex", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => modelBlock(
        "The opening environment favors Indiana's profile, so the available signal still points toward the Fever.",
        ["home_advantage"],
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("opening environment")
  })

  it("keeps a natural model explanation when it does not use a canned causal keyword", async () => {
    const generateReasoning = vi.fn(async (request) => {
      expect(Object.keys(request).sort()).toEqual(["prompt", "system"])
      expect(request.prompt).toContain('"formulaVersion"')
      expect(request.prompt).toContain('"featureAvailability"')
      return modelBlock("Indiana Fever look better equipped across the court for this particular matchup.")
    })
    const result = await finalFrozenForecastGeneration(input, { generateReasoning })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("better equipped")
  })

  it("does not accept a raw context fact as FULL reasoning without an explanation", async () => {
    const fact = "Indiana Fever won their last verified game by 89:77."
    const result = await finalFrozenForecastGeneration({ ...input, mode: "full", verifiedFacts: [fact] }, {
      generateReasoning: async () => ({
        sections: [{
          title: "Form",
          blocks: [{ type: "context", signalIds: [], factIds: ["fact_1"], text: fact }],
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.providerAttempts[0]).toMatchObject({ acceptedBlocks: 0, rejectionReasons: ["non_causal"] })
  })

  it("uses one repair for malformed structured output before falling through", async () => {
    const repairReasoning = vi.fn(async () => modelBlock(
      "Indiana Fever retain the stronger baseline signal, so it remains the best support for the selection.",
    ))
    const result = await finalFrozenForecastGeneration(input, {
      providers: [{ provider: "deepseek", generateReasoning: async () => ({ invalid: true }), repairReasoning }],
    })

    expect(repairReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("deepseek")
  })

  it("uses one repair when the structured-output SDK rejects a malformed provider response", async () => {
    const repairReasoning = vi.fn(async () => modelBlock(
      "Indiana Fever retain the stronger baseline signal, so the selection remains well supported.",
    ))
    const result = await finalFrozenForecastGeneration(input, {
      providers: [{
        provider: "deepseek",
        generateReasoning: async () => { throw new Error("structured output JSON parse failed") },
        repairReasoning,
      }],
    })

    expect(repairReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("deepseek")
  })

  it("continues from a timed-out DeepSeek attempt to Gemini without the renderer", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      providers: [
        { provider: "deepseek", generateReasoning: async () => { throw new DOMException("timed out", "AbortError") } },
        { provider: "gemini", generateReasoning: async () => modelBlock("Indiana Fever's baseline advantage remains decisive enough to support the pick.") },
      ],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("gemini")
    expect(result.providerAttempts).toHaveLength(2)
  })

  it("continues to Groq after DeepSeek and Gemini fail", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      providers: [
        { provider: "deepseek", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "gemini", generateReasoning: async () => { throw new Error("provider unavailable") } },
        { provider: "groq", generateReasoning: async () => modelBlock("Indiana Fever have the stronger baseline signal because it separates the sides and supports the pick.") },
      ],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("groq")
    expect(result.providerAttempts).toHaveLength(3)
  })

  it("keeps valid FULL blocks when one block is unsafe", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, mode: "full" }, {
      providers: [{
        provider: "deepseek",
        generateReasoning: async () => ({
          sections: [{
            title: "Why this percentage",
            blocks: [
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup, which supports the pick." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup, which supports the pick." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup, which supports the pick." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup, which supports the pick." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Las Vegas Aces have a 99% chance according to bookmaker odds." },
            ],
          }],
        }),
      }],
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.providerAttempts[0]).toMatchObject({ acceptedBlocks: 4, rejectedBlocks: 1 })
    expect(result.answer).not.toContain("99%")
  })

  it("keeps a sparse but safe FULL explanation instead of replacing it with deterministic prose", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, mode: "full" }, {
      generateReasoning: async () => ({
        sections: [{
          title: "Why this percentage",
          blocks: [
            { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup." },
          ],
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("Why this percentage")
  })

  it("does not replace several safe blocks with a poorer repair", async () => {
    const repairReasoning = vi.fn(async () => modelBlock(
      "Indiana Fever's baseline signal remains a valid reason to favor the selection.",
    ))
    const result = await finalFrozenForecastGeneration({ ...input, mode: "full" }, {
      providers: [{
        provider: "deepseek",
        repairReasoning,
        generateReasoning: async () => ({
          sections: [{
            title: "Why this percentage",
            blocks: [
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's stronger baseline is the clearest separator in this matchup." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever have a more stable baseline profile, which keeps the edge on their side." },
              { type: "model", signalIds: ["base_strength"], factIds: [], text: "Indiana Fever's core strength still separates the teams, which supports the selection." },
              { type: "model", signalIds: ["unknown_signal"], factIds: [], text: "An unsupported signal changes the game, which should decide the matchup." },
            ],
          }],
        }),
      }],
    })

    expect(repairReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.providerAttempts[0]).toMatchObject({ acceptedBlocks: 3 })
  })

  it("rejects changed server-owned probabilities and winner claims", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => modelBlock("Las Vegas Aces will win with a 99% chance because their odds make them decisive."),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).toContain("Indiana Fever 61%")
    expect(result.answer).not.toContain("99%")
    expect(isValidFrozenForecastRender(input, result.answer)).toBe(true)
  })

  it("rejects raw model diagnostics rather than leaking them to the user", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => modelBlock(
        "Across 12 completed matches, a rating of 1535 versus 1490 creates the edge for Indiana Fever.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).not.toContain("1535")
    expect(result.answer).not.toContain("completed matches")
  })

  it("does not allow contextual news to be presented as the mathematical cause of a frozen percentage", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      verifiedFacts: ["Indiana Fever reported a confirmed absence before the game."],
    }, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "The confirmed absence mathematically drives the model probability toward Indiana Fever.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).not.toContain("mathematically drives")
  })

  it("rejects an invented team or player claim even when its evidence ID is allowed", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      generateReasoning: async () => modelBlock("Boston Celtics will win because an invented quarterback gives them an advantage."),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).not.toContain("Boston Celtics")
  })

  it("uses the renderer only after every provider fails", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      providers: ["deepseek", "gemini", "groq", "openrouter"].map((provider) => ({
        provider,
        generateReasoning: async () => { throw new Error("provider unavailable") },
      })),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.fallbackReason).toBe("all_providers_failed")
  })

  it("marks the renderer as the result of total timeouts only", async () => {
    const result = await finalFrozenForecastGeneration(input, {
      providers: ["deepseek", "gemini", "groq", "openrouter"].map((provider) => ({
        provider,
        generateReasoning: async () => { throw new DOMException("timed out", "AbortError") },
      })),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.generationTimedOut).toBe(true)
    expect(result.fallbackReason).toBe("all_providers_timed_out")
  })

  it("keeps fallback presentation semantic rather than exposing diagnostics", () => {
    const answer = renderFrozenForecastFallback({ ...input, mode: "instant" })
    expect(answer).not.toMatch(/1535|1490|elo|historymatchcount|completed matches/iu)
    expect(answer).toContain("I think Indiana Fever will win.")
    expect(buildFrozenForecastPresentation(input)).toMatchObject({ ratingGap: "small", homeEffect: "small" })
  })
})
