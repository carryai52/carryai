import { describe, expect, it } from "vitest"
import { recordFinalGenerationOutcome } from "./final-generation-metrics"

describe("final generation fallback metrics", () => {
  it("attributes a renderer fallback to the providers that were actually attempted", () => {
    const metrics = recordFinalGenerationOutcome({
      fallbackRendererUsed: true,
      mode: "medium",
      sport: "american-football",
      provider: "server-renderer",
      attemptedProviders: ["deepseek", "gemini"],
    }, 2_000_000_000_000)

    expect(metrics.fallbackRateByProvider).toMatchObject({
      deepseek: 100,
      gemini: 100,
    })
    expect(metrics.fallbackRateByProvider["server-renderer"]).toBeUndefined()
    expect(metrics.fallbackRateBySport).toMatchObject({ "american-football": 100 })
  })
})
