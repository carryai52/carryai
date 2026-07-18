import { afterEach, describe, expect, it, vi } from "vitest"
import {
  buildSportsWebResearchPrompt,
  researchSportsWebContext,
  SPORTS_WEB_RESEARCH_BUDGET_MS,
} from "./web-research"

const analyticalInput = {
  locale: "ru",
  localDate: "2026-07-16",
  mode: "high" as const,
  query: "Argentina Spain",
  queryKind: "analysis" as const,
  timeZone: "Asia/Qyzylorda",
}

describe("sports web research", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("asks for current official and public social sources without bookmaker-derived analysis", () => {
    const prompt = buildSportsWebResearchPrompt({
      locale: "ru",
      localDate: "2026-07-16",
      mode: "full",
      query: "Who will win Argentina or Spain?",
      queryKind: "analysis",
      timeZone: "Asia/Qyzylorda",
    })

    expect(prompt).toContain("official club, athlete, player, league, federation and tournament websites")
    expect(prompt).toContain("publicly accessible verified Instagram and Telegram")
    expect(prompt).toContain("next 30 days")
    expect(prompt).toContain("Do not include bookmaker odds")
    expect(prompt).toContain("Who will win Argentina or Spain?")
  })

  it("returns bounded research and deduplicated URL sources from the grounded model", async () => {
    const runGroundedSearch = vi.fn().mockResolvedValue({
      text: "x".repeat(15_000),
      sources: [
        { title: "Official", url: "https://example.com/official" },
        { title: "Duplicate", url: "https://example.com/official" },
        { title: "Social", url: "https://t.me/example" },
      ],
    })

    const result = await researchSportsWebContext(
      {
        locale: "ru",
        localDate: "2026-07-16",
        mode: "high",
        query: "Argentina Spain",
        queryKind: "analysis",
        timeZone: "Asia/Qyzylorda",
      },
      { runGroundedSearch },
    )

    expect(runGroundedSearch).toHaveBeenCalledOnce()
    expect(result?.summary.length).toBeLessThanOrEqual(12_000)
    expect(result?.sources).toEqual([
      { title: "Official", url: "https://example.com/official" },
      { title: "Social", url: "https://t.me/example" },
    ])
  })

  it.each([
    ["instant", "analysis"],
    ["medium", "analysis"],
    ["high", "factual-sports"],
    ["full", "factual-sports"],
    ["high", "general"],
    ["full", "general"],
  ] as const)("skips grounded research for %s/%s requests", async (mode, queryKind) => {
    const runGroundedSearch = vi.fn()
    const result = await researchSportsWebContext(
      { ...analyticalInput, mode, queryKind },
      { runGroundedSearch },
    )

    expect(result).toBeNull()
    expect(runGroundedSearch).not.toHaveBeenCalled()
  })

  it.each(["high", "full"] as const)("runs grounded research for analytical %s requests", async (mode) => {
    const runGroundedSearch = vi.fn().mockResolvedValue({ text: "verified evidence", sources: [] })

    const result = await researchSportsWebContext(
      { ...analyticalInput, mode },
      { runGroundedSearch },
    )

    expect(result?.summary).toBe("verified evidence")
    expect(runGroundedSearch).toHaveBeenCalledOnce()
  })

  it("fails open when web research is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const result = await researchSportsWebContext(analyticalInput, {
      runGroundedSearch: vi.fn().mockRejectedValue(new Error("quota")),
    })

    expect(result).toBeNull()
  })

  it("fails open at a bounded deadline well below the route duration", async () => {
    vi.useFakeTimers()
    vi.spyOn(console, "warn").mockImplementation(() => {})
    let researchSignal: AbortSignal | undefined
    const runGroundedSearch = vi.fn((_prompt: string, signal?: AbortSignal) => {
      researchSignal = signal
      return new Promise<{ text: string; sources: [] }>(() => {})
    })

    const pending = researchSportsWebContext(analyticalInput, { runGroundedSearch })
    await vi.advanceTimersByTimeAsync(SPORTS_WEB_RESEARCH_BUDGET_MS)

    await expect(pending).resolves.toBeNull()
    expect(SPORTS_WEB_RESEARCH_BUDGET_MS).toBeLessThanOrEqual(10_000)
    expect(researchSignal?.aborted).toBe(true)
  })
})
