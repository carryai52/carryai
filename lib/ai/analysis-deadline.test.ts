import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  ANALYSIS_ROUTE_BUDGET_MS,
  FINAL_GENERATION_BUDGET_MS,
  FINAL_GENERATION_RESERVED_MS,
  FINAL_PROVIDER_BUDGET_MS,
  PERSISTENCE_RENDER_RESERVE_MS,
  PLATFORM_ROUTE_LIMIT_MS,
  QUALITY_REPAIR_BUDGET_MS,
  SERVER_PREPARATION_BUDGET_MS,
  createAnalysisAbortSignal,
} from "./analysis-deadline"

describe("analysis request deadline", () => {
  it("aborts early enough for settlement and propagates client cancellation", async () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    const providerSource = readFileSync(new URL("./providers.ts", import.meta.url), "utf8")
    const configuredSeconds = Number(routeSource.match(/export const maxDuration = (\d+)/)?.[1])
    expect(configuredSeconds * 1_000).toBe(PLATFORM_ROUTE_LIMIT_MS)
    expect(routeSource).toContain("const classificationSignal = createAnalysisAbortSignal(analysisSignal, CLASSIFICATION_STAGE_BUDGET_MS)")
    expect(routeSource).toContain("}, { abortSignal: classificationSignal })")
    expect(providerSource).toContain("if (options.abortSignal?.aborted)")
    expect(ANALYSIS_ROUTE_BUDGET_MS).toBeLessThanOrEqual(PLATFORM_ROUTE_LIMIT_MS - 15_000)
    expect(SERVER_PREPARATION_BUDGET_MS).toBe(25_000)
    expect(FINAL_GENERATION_RESERVED_MS).toBe(15_000)
    expect(PERSISTENCE_RENDER_RESERVE_MS).toBe(2_000)
    expect(FINAL_GENERATION_BUDGET_MS).toBe(12_000)
    expect(FINAL_PROVIDER_BUDGET_MS).toMatchObject({ deepseek: 10_000, gemini: 8_000, groq: 7_000 })
    expect(QUALITY_REPAIR_BUDGET_MS).toBe(6_000)
    expect(routeSource).toContain("frozenProviderBudgetMs(provider, startedAt, analysisStartedAt, stage)")
    expect(routeSource).toContain("const providerStartedAt = new Map<string, number>()")
    expect(routeSource).toContain("createAnalysisAbortSignal(analysisSignal, budgetMs)")
    expect(routeSource).toContain("createAnalysisAbortSignal(analysisSignal, QUALITY_REPAIR_BUDGET_MS)")

    const client = new AbortController()
    const clientSignal = createAnalysisAbortSignal(client.signal, 50)
    client.abort()
    expect(clientSignal.aborted).toBe(true)

    const deadlineSignal = createAnalysisAbortSignal(new AbortController().signal, 5)
    expect(deadlineSignal.aborted).toBe(false)
    await new Promise<void>((resolve) => deadlineSignal.addEventListener("abort", () => resolve(), { once: true }))
    expect(deadlineSignal.aborted).toBe(true)
  })
})
