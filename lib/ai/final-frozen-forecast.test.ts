import { describe, expect, it, vi } from "vitest"
import {
  buildFrozenForecastPresentation,
  finalFrozenForecastGeneration,
  frozenReasoningEvidence,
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

  it("does not publish an NFL Medium draft that repeats one of three independent signals", async () => {
    const nflInput = {
      locale: "en",
      mode: "medium" as const,
      exactEvent: {
        eventId: "nfl-patriots-giants",
        sport: "American Football",
        sportKey: "americanfootball_nfl_preseason",
        home: "New England Patriots",
        away: "New York Giants",
        startTime: "2031-08-19T12:00:00Z",
        isUpcoming: true,
      },
      forecast: {
        eventId: "nfl-patriots-giants",
        home: "New England Patriots",
        away: "New York Giants",
        formulaVersion: "AiCarry NFL Preseason Model v2" as const,
        modelVersion: "AiCarry NFL Preseason Model v2" as const,
        calibrationVersion: "uncalibrated-v1",
        sportProfile: "nfl-preseason" as const,
        marketUsed: false as const,
        probabilities: { "New England Patriots": 53, "New York Giants": 47 },
        rawProbabilities: { "New England Patriots": 53, "New York Giants": 47 },
        calibratedProbabilities: { "New England Patriots": 53, "New York Giants": 47 },
        coverage: 0.72,
        signals: [],
        evidenceIds: [],
        createdAt: "2031-08-18T12:00:00Z",
        dataSnapshotAt: "2031-08-18T12:00:00Z",
        features: {
          model: "nfl-preseason-signals" as const,
          historyMatchCount: 14,
          homeRating: 1545,
          awayRating: 1510,
          homeField: "small" as const,
          restDays: { home: 7, away: 5 },
          quarterback: {
            home: { status: "confirmed" as const, projectedSnaps: 20 },
            away: { status: "expected" as const, projectedSnaps: 12 },
          },
          quarterbacks: {
            home: { qb1: { status: "confirmed" as const, projectedSnaps: 20 }, qb2: { status: "expected" as const, projectedSnaps: 14 }, qb3: { status: "unknown" as const, projectedSnaps: null } },
            away: { qb1: { status: "expected" as const, projectedSnaps: 12 }, qb2: { status: "expected" as const, projectedSnaps: 10 }, qb3: { status: "unknown" as const, projectedSnaps: null } },
          },
          depthChart: { home: "stable" as const, away: "thin" as const },
          rosterChanges: { home: null, away: null },
          injuries: { home: null, away: null },
          coachPreseasonTendency: { home: null, away: null },
          previousSeasonEfficiency: { home: null, away: null },
          strengthOfSchedule: { home: null, away: null },
          preseasonForm: { home: null, away: null },
          rookieOrNewStaff: { home: null, away: null },
          qbAvailabilityDiff: 0.4,
          qbProjectedPlayingTimeDiff: 0.25,
          depthChartStrengthDiff: "unavailable" as const,
          injuryImpactDiff: "unavailable" as const,
          rosterContinuityDiff: "unavailable" as const,
          coachingPreseasonTendencyDiff: "unavailable" as const,
          previousSeasonStrengthDiff: "unavailable" as const,
          preseasonFormDiff: "unavailable" as const,
          restDiff: 2,
          homeAdvantage: 0.16,
          featureAvailability: {},
          nflContextFacts: [],
          nflContextCoverage: 0.72,
          nflContextSources: [],
          nflExternalFeedUsed: false,
          presentationSignals: [
            { kind: "quarterback" as const, favoredSide: "home" as const, strength: "moderate" as const },
            { kind: "rest" as const, favoredSide: "home" as const, strength: "small" as const },
          ],
          sources: [],
        },
      },
    }
    const signalIds = frozenReasoningEvidence(nflInput).modelSignals.map((signal) => signal.id)
    const baseStrength = signalIds.find((id) => id === "base_strength")!
    const homeAdvantage = signalIds.find((id) => id === "home_advantage")!
    const quarterback = signalIds.find((id) => id.startsWith("nfl_quarterback_"))!
    const repairReasoning = vi.fn(async (request: { system: string; prompt: string }) => {
      expect(request.system).toContain("Return at least 2 distinct blocks")
      return modelBlock(
        "New England's baseline still separates the teams, but the gap remains controlled.",
        [baseStrength],
      )
    })

    const result = await finalFrozenForecastGeneration(nflInput, {
      providers: [
        {
          provider: "deepseek",
          generateReasoning: async () => ({
            blocks: [
              {
                type: "model",
                signalIds: [homeAdvantage, baseStrength],
                factIds: [],
                text: "New England's baseline profile is slightly stronger, which keeps the edge on its side.",
              },
              {
                type: "model",
                signalIds: [baseStrength],
                factIds: [],
                text: "The same baseline advantage remains the main separator, so New England stays narrowly ahead.",
              },
            ],
          }),
          repairReasoning,
        },
        {
          provider: "gemini",
          generateReasoning: async () => ({
            blocks: [
              { type: "model", signalIds: [baseStrength], factIds: [], text: "New England's baseline profile is slightly stronger, which gives it the first edge in this matchup." },
              { type: "model", signalIds: [homeAdvantage], factIds: [], text: "Home conditions add a separate practical plus for New England, so the margin does not rest on one factor alone." },
              { type: "model", signalIds: [quarterback], factIds: [], text: "The confirmed quarterback rotation is more stable for New England, which supports the preference without turning it into a runaway call." },
            ],
          }),
        },
      ],
    })

    expect(repairReasoning).toHaveBeenCalledOnce()
    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.generationProvider).toBe("gemini")
    expect(result.providerAttempts[0]).toMatchObject({ status: "rejected", acceptedBlocks: 1 })
    expect(result.qualityDiagnostics.requiredMinimumBlocks).toBe(2)
    expect(result.qualityDiagnostics.acceptedBlocks).toBeGreaterThanOrEqual(2)
    expect(result.qualityDiagnostics.acceptedSignalIds).toHaveLength(2)
  })

  it("renders only the immutable header when FULL has no independent evidence groups", async () => {
    const generateReasoning = vi.fn(async () => modelBlock(
      "The frozen edge supports the listed side, so the same probability remains appropriate.",
      ["forecast_edge"],
    ))
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "full",
      forecast: {
        ...input.forecast,
        probabilities: { "Indiana Fever": 50, "Las Vegas Aces": 50 },
        coverage: 0,
        features: {
          model: "team-baseline-rating" as const,
          historyMatchCount: 0,
          homeRating: 1500,
          awayRating: 1500,
          sources: [],
        },
      },
    }, { generateReasoning })

    expect(generateReasoning).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      fallbackRendererUsed: false,
      generationProvider: "server-header",
      qualityDiagnostics: { requiredMinimumBlocks: 0, acceptedBlocks: 0 },
    })
    expect(result.answer).toContain("I think Indiana Fever will win.")
    expect(result.answer).toContain("Indiana Fever 50%")
    expect(result.answer.split("\n\n")).toHaveLength(2)
    expect(result.answer).not.toContain("frozen edge")
  })

  it("rejects overstated language for a 53/47 edge without a strong selected signal", async () => {
    const softEdgeInput = {
      ...input,
      forecast: {
        ...input.forecast,
        probabilities: { "Indiana Fever": 53, "Las Vegas Aces": 47 },
        features: { ...input.forecast.features, model: "team-baseline-rating" as const },
      },
    }
    const result = await finalFrozenForecastGeneration(softEdgeInput, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever hold a fundamental advantage here because their baseline profile is stronger.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.answer).not.toContain("fundamental advantage")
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
    const homeSignalInput = {
      ...input,
      forecast: {
        ...input.forecast,
        features: { ...input.forecast.features, homeRating: 1500, awayRating: 1500, homeAdvantage: 35 },
      },
    }
    const result = await finalFrozenForecastGeneration(homeSignalInput, {
      generateReasoning: async () => modelBlock(
        "The opening environment favors Indiana's profile, so the available signal still points toward the Fever.",
        ["home_advantage"],
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("home setting")
    expect(result.answer).not.toContain("opening environment")
  })

  it("keeps a natural model explanation when it does not use a canned causal keyword", async () => {
    const generateReasoning = vi.fn(async (request) => {
      expect(Object.keys(request).sort()).toEqual(["prompt", "system"])
      expect(request.prompt).toContain("ALLOWED_MODEL_SIGNALS")
      expect(request.prompt).not.toContain('"formulaVersion"')
      expect(request.prompt).not.toContain('"historyMatchCount"')
      expect(request.prompt).not.toContain('"homeRating"')
      expect(request.prompt).not.toContain('"featureAvailability"')
      return modelBlock("Indiana Fever look better equipped across the court for this particular matchup.")
    })
    const result = await finalFrozenForecastGeneration(input, { generateReasoning })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("stronger baseline")
    expect(result.answer).not.toContain("better equipped")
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

  it("rejects a quarterback claim attached to a verified result fact", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "instant",
      verifiedFacts: ["Indiana Fever defeated Chicago Sky 89:77 in their latest game."],
    }, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "Indiana Fever's quarterback injury weakens their lineup, so the selection is less convincing.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.providerAttempts[0]?.acceptedBlocks).toBe(0)
    expect(result.answer).not.toContain("quarterback injury")
  })

  it("accepts a causal paraphrase of the same verified result", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "instant",
      verifiedFacts: ["Indiana Fever defeated Chicago Sky 89:77 in their latest game."],
    }, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "Indiana Fever's latest win supports their current form, so it reinforces the selection without deciding it alone.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("latest win")
  })

  it("renders a verified result for its explicit subject rather than the forecast winner", async () => {
    const arsenalInput = {
      ...input,
      mode: "instant" as const,
      exactEvent: { ...input.exactEvent, home: "Arsenal", away: "Chelsea" },
      forecast: {
        ...input.forecast,
        home: "Arsenal",
        away: "Chelsea",
        probabilities: { Arsenal: 61, Chelsea: 39 },
      },
      verifiedFacts: ["Chelsea lost 2:1 to Arsenal."],
    }
    const result = await finalFrozenForecastGeneration(arsenalInput, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "Chelsea's latest 2:1 defeat works against them and supports the Arsenal selection.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("Chelsea's latest defeat")
    expect(result.answer).not.toContain("Arsenal's latest defeat")
  })

  it("does not expose an ambiguous multi-team availability fact as causal evidence", () => {
    expect(frozenReasoningEvidence({
      ...input,
      verifiedFacts: ["Indiana Fever vs Las Vegas Aces: Wilson is unavailable."],
    }).contextualFacts).toEqual([])
  })

  it("keeps server-owned final reasoning in the selected supported locale", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, locale: "es", mode: "instant" }, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever tiene el perfil general más fuerte, por lo que esta señal respalda la elección.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("Creo que ganará Indiana Fever")
    expect(result.answer).toContain("perfil base más fuerte")
    expect(result.answer).not.toContain("I think")
  })

  it("rejects an opponent substituted under a valid result fact ID", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "instant",
      verifiedFacts: ["Indiana Fever defeated Chicago Sky 89:77 in their latest game."],
    }, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "Indiana Fever's win over New York Liberty supports their current form and reinforces the selection.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.providerAttempts[0]?.acceptedBlocks).toBe(0)
    expect(result.answer).not.toContain("New York Liberty")
  })

  it("rejects a new number that is absent from the selected fact", async () => {
    const result = await finalFrozenForecastGeneration({
      ...input,
      mode: "instant",
      verifiedFacts: ["Indiana Fever defeated Chicago Sky 89:77 in their latest game."],
    }, {
      generateReasoning: async () => ({
        blocks: [{
          type: "context",
          signalIds: [],
          factIds: ["fact_1"],
          text: "Indiana Fever's latest win extends a 5-game run, so their form supports the selection.",
        }],
      }),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.providerAttempts[0]?.rejectionReasons).toContain("unsupported_context_claim")
  })

  it("accepts a non-NFL recent-form signal without requiring an NFL preseason kind", async () => {
    const basketballInput = {
      ...input,
      mode: "instant" as const,
      forecast: {
        ...input.forecast,
        signals: [{ id: "basketball:recent-form", featureIds: ["recentForm"], favoredSide: "home" as const, strength: "small" as const }],
      },
    }
    expect(frozenReasoningEvidence(basketballInput).modelSignals).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "basketball:recent-form", kind: "recent-form" }),
    ]))

    const result = await finalFrozenForecastGeneration(basketballInput, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever's recent form provides a separate positive signal, so it supports the selection.",
        ["basketball:recent-form"],
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
  })

  it("rejects causal prose that is unrelated to its selected model signal", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, mode: "instant" }, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever have the stronger overall profile because their tactical discipline and bench chemistry separate the teams.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(true)
    expect(result.providerAttempts[0]?.acceptedBlocks).toBe(0)
  })

  it("never publishes unmodeled causal details from otherwise acceptable provider prose", async () => {
    const result = await finalFrozenForecastGeneration({ ...input, mode: "instant" }, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever have the stronger overall profile because their ball movement and rebounding control separate the teams.",
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
    expect(result.answer).toContain("stronger baseline")
    expect(result.answer).not.toMatch(/ball movement|rebounding/i)
  })

  it("does not synthesize legacy causes when an explicit signal envelope contains only unknown signals", () => {
    const unknownSignalInput = {
      ...input,
      forecast: {
        ...input.forecast,
        signals: [{ id: "basketball:tactical-discipline", featureIds: ["tacticalDiscipline"], favoredSide: "home" as const, strength: "strong" as const }],
      },
    }

    expect(frozenReasoningEvidence(unknownSignalInput).modelSignals.map((signal) => signal.id)).toEqual(["forecast_edge"])
  })

  it("maps tennis player strength to a bounded semantic signal", async () => {
    const tennisInput = {
      ...input,
      mode: "instant" as const,
      exactEvent: { ...input.exactEvent, sport: "tennis", sportKey: "tennis_wta" },
      forecast: {
        ...input.forecast,
        signals: [{ id: "tennis:player-strength", featureIds: ["overallElo", "surfaceElo"], favoredSide: "home" as const, strength: "small" as const }],
      },
    }
    expect(frozenReasoningEvidence(tennisInput).modelSignals).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "tennis:player-strength", kind: "player-strength" }),
    ]))

    const result = await finalFrozenForecastGeneration(tennisInput, {
      generateReasoning: async () => modelBlock(
        "Indiana Fever's stronger individual and surface profile provides a small but relevant advantage.",
        ["tennis:player-strength"],
      ),
    })

    expect(result.fallbackRendererUsed).toBe(false)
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
    expect(buildFrozenForecastPresentation(input)).toMatchObject({ ratingGap: "small", homeEffect: "none" })
  })

  it("describes a 75 percent favorite confidently even when evidence depth is limited", () => {
    const answer = renderFrozenForecastFallback({
      ...input,
      locale: "ru",
      forecast: {
        ...input.forecast,
        home: "New England Patriots",
        away: "Indianapolis Colts",
        probabilities: { "New England Patriots": 75, "Indianapolis Colts": 25 },
        features: { ...input.forecast.features, historyMatchCount: 6 },
      },
    })

    expect(answer).not.toMatch(/не (?:делает|выглядит).*безоговорочн|не безоговорочн/iu)
    expect(answer).toMatch(/уверенн|выраженн/iu)
  })
})
