import { describe, expect, it } from "vitest"
import {
  allowedSportsTools,
  canFinishSportsAnalysis,
  collectEligibleUpcomingEventIds,
  createSportsToolEvidence,
  evidenceAuthorizesUpcomingEvent,
  evidenceAuthorizesUpcomingForecast,
} from "./sports-tool-policy"

const tools = [
  "searchUpcomingEvents",
  "calculateAiCarryForecast",
  "getMatchOdds",
  "getFootballDailySlate",
] as const

describe("sports tool access policy", () => {
  it("blocks both the forecast and market until a real event is resolved", () => {
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: false,
      forecastReady: false,
      allowMarketComparison: true,
    })).toEqual(["searchUpcomingEvents"])
  })

  it("keeps the statistical forecast out of LLM tools after event resolution", () => {
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: false,
      allowMarketComparison: true,
    })).toEqual([])
  })

  it("allows market tools only after a frozen forecast and an explicit comparison request", () => {
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: true,
      allowMarketComparison: false,
    })).not.toContain("getMatchOdds")
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: true,
      allowMarketComparison: true,
    })).toEqual(["getMatchOdds", "getFootballDailySlate"])
  })

  it("lets a frozen server forecast finish LLM generation without calculateAiCarryForecast", () => {
    const frozenServerForecast = {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: true,
      allowMarketComparison: false,
    }
    expect(canFinishSportsAnalysis(frozenServerForecast)).toBe(true)
    expect(allowedSportsTools(tools, frozenServerForecast)).toEqual([])
  })

  it("authorizes only an exact explicitly-upcoming fixture from a non-market resolver", () => {
    const now = Date.parse("2031-08-01T00:00:00Z")
    const evidence = createSportsToolEvidence("searchUpcomingEvents", {
      events: [{
        id: "future-1",
        home: "France",
        away: "Spain",
        status: "scheduled",
        startTime: "2031-08-10T18:00:00Z",
        isUpcoming: true,
      }],
    })

    expect(collectEligibleUpcomingEventIds(evidence.toolName, evidence.output, now)).toEqual(new Set(["future-1"]))
    expect(evidenceAuthorizesUpcomingEvent([evidence], "future-1", now)).toBe(true)
    expect(evidenceAuthorizesUpcomingForecast([evidence], {
      eventId: "future-1",
      home: "France",
      away: "Spain",
    }, now)).toBe(true)
    expect(evidenceAuthorizesUpcomingForecast([evidence], {
      eventId: "future-1",
      home: "Argentina",
      away: "Spain",
    }, now)).toBe(false)
    expect(evidenceAuthorizesUpcomingEvent([evidence], "future-2", now)).toBe(false)
  })

  it("removes the forecast tool permanently after the first formula result", () => {
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: true,
      allowMarketComparison: false,
    })).not.toContain("calculateAiCarryForecast")
    expect(allowedSportsTools(tools, {
      analysis: true,
      resolvedEventSeen: true,
      forecastReady: true,
      allowMarketComparison: true,
    })).not.toContain("calculateAiCarryForecast")
  })

  it.each([
    ["finished fixture", createSportsToolEvidence("searchUpcomingEvents", {
      events: [{
        id: "not-upcoming",
        home: "France",
        away: "Spain",
        status: "finished",
        startTime: "2031-08-10T18:00:00Z",
        isUpcoming: false,
      }],
    })],
    ["past fixture", createSportsToolEvidence("searchUpcomingEvents", {
      events: [{
        id: "not-upcoming",
        home: "France",
        away: "Spain",
        status: "scheduled",
        startTime: "2031-07-10T18:00:00Z",
        isUpcoming: true,
      }],
    })],
    ["recent-results collection", createSportsToolEvidence("searchFootballMatches", {
      recentResults: [{
        id: "not-upcoming",
        home: "France",
        away: "Spain",
        status: "FT",
        startTime: "2031-07-10T18:00:00Z",
        isUpcoming: true,
      }],
    })],
    ["market tool", createSportsToolEvidence("getFootballDailySlate", {
      matches: [{
        fixtureId: "not-upcoming",
        home: "France",
        away: "Spain",
        status: "NS",
        startTime: "2031-08-10T18:00:00Z",
        isUpcoming: true,
      }],
    })],
  ])("does not authorize a %s", (_label, evidence) => {
    expect(evidenceAuthorizesUpcomingEvent([evidence], "not-upcoming", Date.parse("2031-08-01T00:00:00Z"))).toBe(false)
  })

  it("does not treat raw web research mentioning an ID as fixture authorization", () => {
    expect(evidenceAuthorizesUpcomingEvent(
      [{ webResearch: "The future fixture id is web-only-id and it is upcoming." }],
      "web-only-id",
      Date.parse("2031-08-01T00:00:00Z"),
    )).toBe(false)
  })
})
