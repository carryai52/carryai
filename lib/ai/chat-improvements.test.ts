import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { canAnalyzeFeaturedMatch, type FeaturedMatchCandidate } from "../featured-match"
import { buildFollowUpsData, buildMatchSummaryData } from "./chat-presentation"
import { isFollowUpForMatch } from "./chat-match-context"
import { resolveOpenRouterModel } from "./provider-model"

describe("chat reliability improvements", () => {
  it("never promotes a fallback-only featured event to the analyzer", () => {
    const fallbackOnly: FeaturedMatchCandidate = {
      id: "sportsdb-1",
      sport: "American Football",
      tournament: "NFL",
      stage: null,
      home: "New England Patriots",
      away: "Indianapolis Colts",
      startTime: "2026-08-01T18:00:00Z",
      status: null,
    }
    expect(canAnalyzeFeaturedMatch(fallbackOnly)).toBe(false)
    expect(canAnalyzeFeaturedMatch({ ...fallbackOnly, scheduleKey: "americanfootball_nfl" })).toBe(true)
  })

  it("builds a trusted match card and three sendable football follow-ups", () => {
    const evidence = [{
      toolName: "searchUpcomingEvents",
      output: {
        events: [{
          id: "fixture-1",
          bestOf: 1,
          sport: "Soccer",
          tournament: "FIFA World Cup",
          startTime: "2026-07-25T18:00:00Z",
          localStart: "25 \u0438\u044e\u043b. 2026 \u0433., 23:00 (GMT+5)",
          isUpcoming: true,
          home: "Spain",
          away: "Argentina",
          homeLogo: "https://r2.thesportsdb.com/images/media/team/badge/spain.png",
          awayLogo: "https://r2.thesportsdb.com/images/media/team/badge/argentina.png",
        }],
      },
    }]
    const summary = buildMatchSummaryData({
      eventId: "fixture-1",
      home: "Spain",
      away: "Argentina",
      formulaVersion: "AiCarry Independent Model v1",
      marketUsed: false,
      probabilities: { Spain: 46, Draw: 28, Argentina: 26 },
      confidence: "medium",
      coverage: 0.5,
      contributions: [],
    }, evidence)

    expect(summary).toMatchObject({
      eventId: "fixture-1",
      tournament: "FIFA World Cup",
      home: { name: "Spain", probability: 46 },
      away: { name: "Argentina", probability: 26 },
      drawProbability: 28,
      bestOf: 1,
    })
    expect(summary?.home.logo).toContain("thesportsdb.com")
    expect(summary?.away.logo).toContain("thesportsdb.com")
    const followUps = buildFollowUpsData(summary!, "ru")
    expect(followUps.items).toHaveLength(3)
    expect(followUps.items.map((item) => item.id)).toEqual(["goals", "penalties", "scorers"])
    expect(followUps.items.every((item) => item.prompt.includes("Spain") && item.prompt.includes("Argentina"))).toBe(true)
    expect(followUps.items.every((item) => item.prompt.includes("FIFA World Cup"))).toBe(true)
    expect(followUps.items.map((item) => item.prompt).join(" ")).not.toMatch(/same confirmed match|do not search|ask for clarification/iu)
    expect(followUps.items.every((item) => isFollowUpForMatch(item.prompt, summary))).toBe(true)
  })

  it("never offers soccer goals, penalties, or goalscorers follow-ups for NFL", () => {
    const summary = {
      eventId: "nfl-preseason-1",
      sport: "American Football",
      sportKey: "americanfootball_nfl_preseason",
      tournament: "NFL Preseason",
      home: { name: "New England Patriots", probability: 58 },
      away: { name: "New York Giants", probability: 42 },
    }

    const followUps = buildFollowUpsData(summary, "ru")
    expect(followUps.items.map((item) => item.id)).toEqual(["points", "quarterbacks", "key-matchups"])
    expect(followUps.items.map((item) => item.label).join(" ")).not.toMatch(/гол|пенальт|goalscorer|penalty/iu)
  })

  it("does not render a confidence label in the match card", () => {
    const source = readFileSync(new URL("../../components/chat-messages.tsx", import.meta.url), "utf8")
    expect(source).not.toContain("confidenceTitle")
    expect(source).toContain("data.home.logo")
  })

  it("prefetches universal team context for a classified match", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    expect(routeSource).toContain("searchAnyTeamData")
    expect(routeSource).toContain("SERVER-PREFETCHED TEAM CONTEXT")
    expect(routeSource).toContain("buildMatchSummaryData")
  })

  it("requires current web research in every analysis mode", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    expect(routeSource).toContain("In EVERY analysis mode, use the supplied current web research")
    expect(routeSource).toContain("use at least two relevant concrete facts from different excerpts")
    expect(routeSource).toContain("CURRENT MULTI-SOURCE WEB RESEARCH — MANDATORY INPUT")
  })

  it("keeps the visible source list focused", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    expect(routeSource).toContain(".slice(0, 5)")
    expect(routeSource).toContain("the\\s+odds\\s+api")
  })

  it("renders match metadata and follow-ups after a verified forecast", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    expect(routeSource).toContain("buildMatchSummaryData")
    expect(routeSource).toContain('type: "data-matchSummary"')
    expect(routeSource).toContain('type: "data-followUps"')
  })
  it("never persists or charges an unverified fallback answer", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    expect(routeSource).not.toContain("buildDegradedAnalysisAnswer")
    expect(routeSource).not.toContain("buildDegradedFollowUpAnswer")
    expect(routeSource).not.toContain("persistFreeAnalysisAnswer")
    expect(routeSource).toContain("refundAnalysisReservation")
  })

  it("re-resolves a featured match on the server before freezing its forecast", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    const chatAreaSource = readFileSync(new URL("../../components/chat-area.tsx", import.meta.url), "utf8")
    expect(routeSource).toContain("hintedFeaturedEvent.home")
    expect(routeSource).toContain("startTime: new Date(start).toISOString()")
    expect(routeSource).toContain("sportKey: featuredMatchHint.sportKey")
    expect(routeSource).toContain("serverForecastRequestFromConfirmedEvent(exactEvent)")
    expect(routeSource).toContain("forecastEvidenceSource: FIXTURE_IDENTITY_EVIDENCE_SOURCE")
    expect(chatAreaSource).toContain("home: featuredMatch.home")
    expect(chatAreaSource).toContain("startTime: featuredMatch.startTime")
    expect(routeSource).not.toContain("buildDegradedAnalysisAnswer")
    expect(routeSource).not.toContain("buildDegradedFollowUpAnswer")
    expect(routeSource).not.toContain("persistFreeAnalysisAnswer")
  })

  it("uses one tool-free final generation after a server forecast is frozen", () => {
    const routeSource = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8")
    const start = routeSource.indexOf("const useFinalFrozenForecastGeneration")
    const end = routeSource.indexOf("if (!completed) {", start)
    const frozenPath = routeSource.slice(start, end)

    expect(frozenPath).toContain("finalFrozenForecastGeneration")
    expect(frozenPath).toContain("frozenProviderBudgetMs")
    expect(frozenPath).toContain("const providerStartedAt = new Map<string, number>()")
    expect(frozenPath).toContain("return candidates.map")
    expect(frozenPath).toContain("generateText({")
    expect(frozenPath).not.toContain("tools:")
    expect(frozenPath).not.toContain("prepareStep")
    expect(frozenPath).not.toContain("stopWhen")
  })
  it("replaces the retired OpenRouter slug without overriding a custom model", () => {
    expect(resolveOpenRouterModel(undefined)).toBe("openrouter/free")
    expect(resolveOpenRouterModel("meta-llama/llama-3.3-70b-instruct:free")).toBe("openrouter/free")
    expect(resolveOpenRouterModel("anthropic/claude-sonnet-4")).toBe("anthropic/claude-sonnet-4")
  })
})

